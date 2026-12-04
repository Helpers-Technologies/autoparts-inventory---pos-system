"use strict";

const { createServer, Types } = require("mysql2");

async function launchSahlMysqlFixture({ provision = false } = {}) {
  const tables = {
    stores: [{ id: 1, title: "Main source" }, { id: 2, title: "Overflow" }],
    items: [{ id: 21, code1: "ITEM-21", title: "Synthetic stock", avg_cost: 0,
      price1: "108.25", price2: "85.50", price3: "77.35", price4: "73.75" }],
    items_units: [{ item_id: 21, uqty1: 10, uqty2: 1 }],
    stores_items: [{ store_id: 1, item_id: 21, qty: 7.8 }, { store_id: 2, item_id: 21, qty: 5.7 }],
    accounts: [
      { id: 1, title: "اسم الحساب", code: "كود الحساب", kind: "customer", balance_out: 999 },
      { id: 2, title: "Synthetic customer", code: "C2", kind: "customer", balance_out: 35 },
    ],
  };
  if (provision) tables.users = [{ id: 1, pass: "synthetic excluded field" }];
  const readers = new Map();
  const queries = [];
  const columns = (names, table = "") => names.map(name => ({
    catalog: "def", schema: "sahl_fixture", table, orgTable: table, name, orgName: name,
    characterSet: 45, columnType: Types.VAR_STRING, columnLength: 255, flags: 0, decimals: 0,
  }));
  const availableColumns = Object.entries(tables).flatMap(([table_name, rows]) =>
    Object.keys(rows[0]).map(column_name => ({ table_name, column_name })));
  const server = createServer(connection => {
    let currentUser;
    connection.on("error", () => connection.end());
    connection.serverHandshake({
      protocolVersion: 10, serverVersion: "8.0.0-partflow-fixture", connectionId: 1, statusFlags: 2,
      characterSet: 45, capabilityFlags: 0x0000f7ff,
      authCallback(client, done) {
        currentUser = client.user;
        const authorized = client.database === "sahl_fixture" &&
          (currentUser === "audit_reader" || (provision && (currentUser === "audit_sahl_admin" || readers.has(currentUser))));
        done(null, authorized ? null : { code: 1045, message: "Unexpected synthetic credentials" });
        connection._resetSequenceId();
      },
    });
    const handleQuery = sql => {
      queries.push(sql.replace(/( IDENTIFIED BY )'.*'$/, "$1[redacted]"));
      const create = /^CREATE USER '(sahl_reader_[a-f0-9]+)'@'127\.0\.0\.1' IDENTIFIED BY '[A-Za-z0-9_-]+'$/.exec(sql);
      const grant = /^GRANT SELECT \((.+)\) ON `sahl_fixture`\.`(\w+)` TO '(sahl_reader_[a-f0-9]+)'@'127\.0\.0\.1'$/.exec(sql);
      if (currentUser === "audit_sahl_admin" && create) {
        readers.set(create[1], []);
        connection.writeOk();
        return;
      }
      if (currentUser === "audit_sahl_admin" && grant && readers.has(grant[3])) {
        readers.get(grant[3]).push(sql);
        connection.writeOk();
        return;
      }
      if (sql === "SHOW GRANTS" && readers.has(currentUser)) {
        const privileges = [`GRANT USAGE ON *.* TO '${currentUser}'@'127.0.0.1'`, ...readers.get(currentUser)];
        connection.writeTextResult(privileges.map(privilege => ({ privilege })), columns(["privilege"]));
        return;
      }
      if (["SET SESSION TRANSACTION READ ONLY", "START TRANSACTION READ ONLY", "COMMIT", "ROLLBACK"].includes(sql)) {
        connection.writeOk();
      } else if (sql === "SELECT VERSION() AS version, DATABASE() AS db") {
        connection.writeTextResult([{ version: "8.0.0-partflow-fixture", db: "sahl_fixture" }], columns(["version", "db"]));
      } else if (sql.startsWith("SELECT TABLE_NAME AS table_name")) {
        connection.writeTextResult(availableColumns, columns(["table_name", "column_name"]));
      } else {
        const selected = /^SELECT (`\w+`(?:, `\w+`)*) FROM `(\w+)`(?: LIMIT 50001)?$/.exec(sql);
        if (!selected || !Object.hasOwn(tables, selected[2])) {
          connection.writeError({ code: 1064, message: "Unexpected SQL in the synthetic SAHL fixture" });
          return;
        }
        const [, fields, table] = selected;
        connection.writeTextResult(tables[table], columns(fields.replaceAll("`", "").split(", "), table));
      }
    };
    connection.on("query", handleQuery);
    connection.on("stmt_prepare", handleQuery);
    connection.on("packet", () => connection._resetSequenceId());
  });
  await new Promise((resolve, reject) => {
    server._server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  return {
    port: server._server.address().port,
    queries,
    renameItem: title => { tables.items[0].title = title; },
    close: () => new Promise(resolve => server.close(resolve)),
  };
}

module.exports = { launchSahlMysqlFixture };
