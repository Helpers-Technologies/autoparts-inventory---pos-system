import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import mysql from "mysql2/promise";
import { DEFAULT_VIDEOS } from "./knowledge-base.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LOCAL_DB_PATH = path.resolve(__dirname, "..", "data", "local-db.json");

function createEmptyLocalStore() {
  return {
    leads: [],
    trials: [],
    trialEvents: [],
    videos: DEFAULT_VIDEOS.map((v, idx) => ({ ...v, sortOrder: idx + 1, isActive: true })),
    chatLogs: [],
  };
}

function createLocalFileDb(filePath = LOCAL_DB_PATH) {
  let state = createEmptyLocalStore();
  try {
    if (fs.existsSync(filePath)) {
      const parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
      state = { ...createEmptyLocalStore(), ...parsed };
    }
  } catch {
    state = createEmptyLocalStore();
  }

  function persist() {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, JSON.stringify(state, null, 2), "utf8");
  }

  return {
    kind: "local-json",
    async init() {
      persist();
    },
    async createLead(lead) {
      const row = { id: crypto.randomUUID(), ...lead, downloadedAt: null, createdAt: new Date().toISOString() };
      state.leads.unshift(row);
      persist();
      return row;
    },
    async findLeadByTrialCode(trialCode) {
      return state.leads.find((l) => l.trialCode === trialCode) || null;
    },
    async findLeadByPhone(phone) {
      return state.leads.find((l) => l.phone === phone) || null;
    },
    async markLeadDownloaded(trialCode) {
      const lead = state.leads.find((l) => l.trialCode === trialCode);
      if (lead && !lead.downloadedAt) {
        lead.downloadedAt = new Date().toISOString();
        persist();
      }
    },
    async findTrialByStableCore(stableCoreHash) {
      return state.trials.find((t) => t.stableCoreHash === stableCoreHash) || null;
    },
    async findTrialByPhoneHash(phoneHash) {
      return state.trials.find((t) => t.leadPhoneHash && t.leadPhoneHash === phoneHash) || null;
    },
    async findTrialById(trialId) {
      return state.trials.find((t) => t.trialId === trialId) || null;
    },
    async createTrial(trial) {
      state.trials.unshift(trial);
      persist();
      return trial;
    },
    async updateTrial(trialId, patch) {
      const idx = state.trials.findIndex((t) => t.trialId === trialId);
      if (idx === -1) return null;
      state.trials[idx] = { ...state.trials[idx], ...patch, lastSeenAt: new Date().toISOString() };
      persist();
      return state.trials[idx];
    },
    async logTrialEvent(event) {
      state.trialEvents.unshift({ id: crypto.randomUUID(), ...event, createdAt: new Date().toISOString() });
      if (state.trialEvents.length > 2000) state.trialEvents.length = 2000;
      persist();
    },
    async listVideos(onlyActive = true) {
      return state.videos
        .filter((v) => (!onlyActive ? true : v.isActive !== false))
        .sort((a, b) => (a.sortOrder || 99) - (b.sortOrder || 99));
    },
    async upsertVideo(video) {
      const id = video.id || `vid-${crypto.randomBytes(4).toString("hex")}`;
      const idx = state.videos.findIndex((v) => v.id === id);
      const record = {
        id,
        slug: video.slug || id,
        format: video.format === "reel" ? "reel" : "youtube",
        titleAr: video.titleAr,
        titleEn: video.titleEn || "",
        descriptionAr: video.descriptionAr || "",
        featureKey: video.featureKey || "overview",
        planTier: video.planTier || "starter",
        videoUrl: video.videoUrl || "",
        thumbnailUrl: video.thumbnailUrl || "",
        externalUrl: video.externalUrl || "",
        durationSec: Number(video.durationSec) || 60,
        keywords: Array.isArray(video.keywords) ? video.keywords : [],
        sortOrder: Number(video.sortOrder) || (idx >= 0 ? state.videos[idx].sortOrder : state.videos.length + 1),
        isActive: video.isActive !== false,
      };
      if (idx >= 0) state.videos[idx] = record;
      else state.videos.push(record);
      persist();
      return record;
    },
    async deleteVideo(id) {
      state.videos = state.videos.filter((v) => v.id !== id);
      persist();
    },
    async logChat(entry) {
      state.chatLogs.unshift({ id: crypto.randomUUID(), ...entry, createdAt: new Date().toISOString() });
      if (state.chatLogs.length > 1000) state.chatLogs.length = 1000;
      persist();
    },
    async getAdminOverview() {
      const trialByCode = new Map(state.trials.map((t) => [t.trialCode, t]));
      return {
        stats: {
          totalLeads: state.leads.length,
          downloadedLeads: state.leads.filter((l) => Boolean(l.downloadedAt)).length,
          activeTrials: state.trials.filter((t) => t.status === "active").length,
          exhaustedTrials: state.trials.filter((t) => t.status === "exhausted").length,
          hotTrials: state.trials.filter((t) => {
            const used = Number(t.highWater?.salesInvoices || 0);
            const cap = Number(t.quotas?.salesInvoices || 30) + Number(t.bonusSales || 0);
            return used >= Math.ceil(cap * 0.65) && t.status !== "converted";
          }).length,
          convertedTrials: state.trials.filter((t) => t.status === "converted").length,
          totalChats: state.chatLogs.length,
        },
        leads: state.leads.slice(0, 200).map((lead) => ({
          ...lead,
          trial: trialByCode.get(lead.trialCode) || null,
        })),
        trials: state.trials.slice(0, 200),
        videos: await this.listVideos(false),
      };
    },
  };
}

function createMysqlDb() {
  const pool = mysql.createPool({
    host: process.env.MYSQL_HOST,
    port: Number(process.env.MYSQL_PORT || 3306),
    user: process.env.MYSQL_USER,
    password: process.env.MYSQL_PASSWORD,
    database: process.env.MYSQL_DATABASE,
    waitForConnections: true,
    connectionLimit: 10,
    charset: "utf8mb4",
  });

  const parseJson = (raw, fallback) => {
    try {
      return typeof raw === "string" ? JSON.parse(raw) : raw ?? fallback;
    } catch {
      return fallback;
    }
  };

  return {
    kind: "mysql",
    async init() {
      await pool.query(`CREATE TABLE IF NOT EXISTS leads (
        id VARCHAR(64) PRIMARY KEY,
        name VARCHAR(160) NOT NULL,
        phone VARCHAR(32) NOT NULL,
        email VARCHAR(160) NULL,
        shop_name VARCHAR(180) NOT NULL,
        business_type VARCHAR(80) NULL,
        branches_count VARCHAR(24) NULL,
        device_type VARCHAR(24) NULL,
        utm_source VARCHAR(120) NULL,
        utm_campaign VARCHAR(120) NULL,
        utm_content VARCHAR(120) NULL,
        trial_code VARCHAR(32) UNIQUE NOT NULL,
        downloaded_at DATETIME NULL,
        created_at DATETIME NOT NULL,
        INDEX idx_leads_phone (phone)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);

      await pool.query(`CREATE TABLE IF NOT EXISTS trials (
        trial_id VARCHAR(64) PRIMARY KEY,
        trial_code VARCHAR(32) NOT NULL,
        machine_hash VARCHAR(64) NOT NULL,
        stable_core_hash VARCHAR(64) UNIQUE NOT NULL,
        lead_phone_hash VARCHAR(64) NULL,
        is_virtual_machine TINYINT(1) DEFAULT 0,
        status VARCHAR(32) NOT NULL DEFAULT 'active',
        quotas_json JSON NOT NULL,
        high_water_json JSON NOT NULL,
        bonus_sales INT NOT NULL DEFAULT 0,
        preview_tier VARCHAR(32) NOT NULL DEFAULT 'pro',
        tour_completed TINYINT(1) DEFAULT 0,
        tamper_detected TINYINT(1) DEFAULT 0,
        issued_at DATETIME NOT NULL,
        expires_at DATETIME NOT NULL,
        last_seen_at DATETIME NOT NULL,
        INDEX idx_trials_code (trial_code)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);

      await pool.query(`CREATE TABLE IF NOT EXISTS trial_events (
        id VARCHAR(64) PRIMARY KEY,
        trial_id VARCHAR(64) NOT NULL,
        event_type VARCHAR(48) NOT NULL,
        payload_json JSON NULL,
        ip_address VARCHAR(64) NULL,
        created_at DATETIME NOT NULL,
        INDEX idx_events_trial (trial_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);

      await pool.query(`CREATE TABLE IF NOT EXISTS videos (
        id VARCHAR(64) PRIMARY KEY,
        slug VARCHAR(96) NOT NULL,
        format VARCHAR(24) NOT NULL DEFAULT 'youtube',
        title_ar VARCHAR(255) NOT NULL,
        title_en VARCHAR(255) NULL,
        description_ar TEXT NULL,
        feature_key VARCHAR(64) NULL,
        plan_tier VARCHAR(32) NULL,
        video_url VARCHAR(512) NULL,
        thumbnail_url VARCHAR(512) NULL,
        external_url VARCHAR(512) NULL,
        duration_sec INT DEFAULT 60,
        keywords_json JSON NULL,
        sort_order INT DEFAULT 1,
        is_active TINYINT(1) DEFAULT 1
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);

      // Safe forward migration for existing MySQL tables
      for (const alterSql of [
        "ALTER TABLE videos ADD COLUMN format VARCHAR(24) NOT NULL DEFAULT 'youtube'",
        "ALTER TABLE videos ADD COLUMN title_en VARCHAR(255) NULL",
        "ALTER TABLE videos ADD COLUMN thumbnail_url VARCHAR(512) NULL",
        "ALTER TABLE videos ADD COLUMN external_url VARCHAR(512) NULL",
      ]) {
        try {
          await pool.query(alterSql);
        } catch {
          // Column already exists
        }
      }

      await pool.query(`CREATE TABLE IF NOT EXISTS chat_logs (
        id VARCHAR(64) PRIMARY KEY,
        session_id VARCHAR(64) NULL,
        user_message TEXT NOT NULL,
        bot_reply TEXT NOT NULL,
        suggested_tier VARCHAR(32) NULL,
        created_at DATETIME NOT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);

      const [existingVideos] = await pool.query("SELECT COUNT(*) AS cnt FROM videos");
      if (Number(existingVideos[0]?.cnt || 0) === 0) {
        for (let i = 0; i < DEFAULT_VIDEOS.length; i++) {
          await this.upsertVideo({ ...DEFAULT_VIDEOS[i], sortOrder: i + 1, isActive: true });
        }
      }
    },
    async createLead(lead) {
      const id = crypto.randomUUID();
      const now = new Date();
      await pool.query(
        `INSERT INTO leads (id, name, phone, email, shop_name, business_type, branches_count, device_type, utm_source, utm_campaign, utm_content, trial_code, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, lead.name, lead.phone, lead.email || null, lead.shopName, lead.businessType || null, lead.branchesCount || null, lead.deviceType || "desktop", lead.utmSource || null, lead.utmCampaign || null, lead.utmContent || null, lead.trialCode, now],
      );
      return { id, ...lead, downloadedAt: null, createdAt: now.toISOString() };
    },
    async findLeadByTrialCode(trialCode) {
      const [rows] = await pool.query("SELECT * FROM leads WHERE trial_code = ? LIMIT 1", [trialCode]);
      const r = rows[0];
      if (!r) return null;
      return { id: r.id, name: r.name, phone: r.phone, email: r.email, shopName: r.shop_name, businessType: r.business_type, trialCode: r.trial_code, downloadedAt: r.downloaded_at, createdAt: r.created_at };
    },
    async findLeadByPhone(phone) {
      const [rows] = await pool.query("SELECT * FROM leads WHERE phone = ? ORDER BY created_at DESC LIMIT 1", [phone]);
      const r = rows[0];
      if (!r) return null;
      return { id: r.id, name: r.name, phone: r.phone, email: r.email, shopName: r.shop_name, businessType: r.business_type, trialCode: r.trial_code, downloadedAt: r.downloaded_at, createdAt: r.created_at };
    },
    async markLeadDownloaded(trialCode) {
      await pool.query("UPDATE leads SET downloaded_at = COALESCE(downloaded_at, NOW()) WHERE trial_code = ?", [trialCode]);
    },
    _mapTrial(r) {
      if (!r) return null;
      return {
        trialId: r.trial_id,
        trialCode: r.trial_code,
        machineHash: r.machine_hash,
        stableCoreHash: r.stable_core_hash,
        leadPhoneHash: r.lead_phone_hash,
        isVirtualMachine: Boolean(r.is_virtual_machine),
        status: r.status,
        quotas: parseJson(r.quotas_json, {}),
        highWater: parseJson(r.high_water_json, {}),
        bonusSales: Number(r.bonus_sales || 0),
        previewTier: r.preview_tier || "pro",
        tourCompleted: Boolean(r.tour_completed),
        tamperDetected: Boolean(r.tamper_detected),
        issuedAt: new Date(r.issued_at).toISOString(),
        expiresAt: new Date(r.expires_at).toISOString(),
        lastSeenAt: new Date(r.last_seen_at).toISOString(),
      };
    },
    async findTrialByStableCore(stableCoreHash) {
      const [rows] = await pool.query("SELECT * FROM trials WHERE stable_core_hash = ? LIMIT 1", [stableCoreHash]);
      return this._mapTrial(rows[0]);
    },
    async findTrialByPhoneHash(phoneHash) {
      const [rows] = await pool.query("SELECT * FROM trials WHERE lead_phone_hash = ? LIMIT 1", [phoneHash]);
      return this._mapTrial(rows[0]);
    },
    async findTrialById(trialId) {
      const [rows] = await pool.query("SELECT * FROM trials WHERE trial_id = ? LIMIT 1", [trialId]);
      return this._mapTrial(rows[0]);
    },
    async createTrial(t) {
      await pool.query(
        `INSERT INTO trials (trial_id, trial_code, machine_hash, stable_core_hash, lead_phone_hash, is_virtual_machine, status, quotas_json, high_water_json, bonus_sales, preview_tier, tour_completed, tamper_detected, issued_at, expires_at, last_seen_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [t.trialId, t.trialCode, t.machineHash, t.stableCoreHash, t.leadPhoneHash || null, t.isVirtualMachine ? 1 : 0, t.status, JSON.stringify(t.quotas), JSON.stringify(t.highWater), t.bonusSales || 0, t.previewTier || "pro", t.tourCompleted ? 1 : 0, t.tamperDetected ? 1 : 0, new Date(t.issuedAt), new Date(t.expiresAt), new Date()],
      );
      return t;
    },
    async updateTrial(trialId, patch) {
      const current = await this.findTrialById(trialId);
      if (!current) return null;
      const next = { ...current, ...patch };
      await pool.query(
        `UPDATE trials SET status=?, high_water_json=?, bonus_sales=?, preview_tier=?, tour_completed=?, tamper_detected=?, last_seen_at=NOW() WHERE trial_id=?`,
        [next.status, JSON.stringify(next.highWater), next.bonusSales || 0, next.previewTier || "pro", next.tourCompleted ? 1 : 0, next.tamperDetected ? 1 : 0, trialId],
      );
      return next;
    },
    async logTrialEvent(event) {
      await pool.query(
        "INSERT INTO trial_events (id, trial_id, event_type, payload_json, ip_address, created_at) VALUES (?, ?, ?, ?, ?, NOW())",
        [crypto.randomUUID(), event.trialId, event.eventType, JSON.stringify(event.payload || {}), event.ipAddress || null],
      );
    },
    async listVideos(onlyActive = true) {
      const [rows] = await pool.query(
        `SELECT * FROM videos ${onlyActive ? "WHERE is_active = 1" : ""} ORDER BY sort_order ASC`,
      );
      return rows.map((r) => ({
        id: r.id,
        slug: r.slug,
        format: r.format === "reel" ? "reel" : "youtube",
        titleAr: r.title_ar,
        titleEn: r.title_en || "",
        descriptionAr: r.description_ar || "",
        featureKey: r.feature_key || "overview",
        planTier: r.plan_tier || "starter",
        videoUrl: r.video_url || "",
        thumbnailUrl: r.thumbnail_url || "",
        externalUrl: r.external_url || "",
        durationSec: Number(r.duration_sec || 60),
        keywords: parseJson(r.keywords_json, []),
        sortOrder: Number(r.sort_order || 1),
        isActive: Boolean(r.is_active),
      }));
    },
    async upsertVideo(v) {
      const id = v.id || `vid-${crypto.randomBytes(4).toString("hex")}`;
      const format = v.format === "reel" ? "reel" : "youtube";
      await pool.query(
        `INSERT INTO videos (id, slug, format, title_ar, title_en, description_ar, feature_key, plan_tier, video_url, thumbnail_url, external_url, duration_sec, keywords_json, sort_order, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE format=VALUES(format), title_ar=VALUES(title_ar), title_en=VALUES(title_en), description_ar=VALUES(description_ar), feature_key=VALUES(feature_key), plan_tier=VALUES(plan_tier), video_url=VALUES(video_url), thumbnail_url=VALUES(thumbnail_url), external_url=VALUES(external_url), duration_sec=VALUES(duration_sec), keywords_json=VALUES(keywords_json), sort_order=VALUES(sort_order), is_active=VALUES(is_active)`,
        [id, v.slug || id, format, v.titleAr, v.titleEn || "", v.descriptionAr || "", v.featureKey || "overview", v.planTier || "starter", v.videoUrl || "", v.thumbnailUrl || "", v.externalUrl || "", Number(v.durationSec || 60), JSON.stringify(v.keywords || []), Number(v.sortOrder || 1), v.isActive !== false ? 1 : 0],
      );
      return { ...v, id, format };
    },
    async deleteVideo(id) {
      await pool.query("DELETE FROM videos WHERE id = ?", [id]);
    },
    async logChat(entry) {
      await pool.query(
        "INSERT INTO chat_logs (id, session_id, user_message, bot_reply, suggested_tier, created_at) VALUES (?, ?, ?, ?, ?, NOW())",
        [crypto.randomUUID(), entry.sessionId || null, entry.userMessage, entry.botReply, entry.suggestedTier || null],
      );
    },
    async getAdminOverview() {
      const [leadRows] = await pool.query("SELECT * FROM leads ORDER BY created_at DESC LIMIT 200");
      const [trialRows] = await pool.query("SELECT * FROM trials ORDER BY last_seen_at DESC LIMIT 200");
      const [chatCount] = await pool.query("SELECT COUNT(*) AS cnt FROM chat_logs");
      const trials = trialRows.map((r) => this._mapTrial(r));
      const trialByCode = new Map(trials.map((t) => [t.trialCode, t]));
      const leads = leadRows.map((r) => ({
        id: r.id,
        name: r.name,
        phone: r.phone,
        email: r.email,
        shopName: r.shop_name,
        businessType: r.business_type,
        deviceType: r.device_type,
        utmSource: r.utm_source,
        utmCampaign: r.utm_campaign,
        trialCode: r.trial_code,
        downloadedAt: r.downloaded_at,
        createdAt: r.created_at,
        trial: trialByCode.get(r.trial_code) || null,
      }));
      return {
        stats: {
          totalLeads: leads.length,
          downloadedLeads: leads.filter((l) => Boolean(l.downloadedAt)).length,
          activeTrials: trials.filter((t) => t.status === "active").length,
          exhaustedTrials: trials.filter((t) => t.status === "exhausted").length,
          hotTrials: trials.filter((t) => {
            const used = Number(t.highWater?.salesInvoices || 0);
            const cap = Number(t.quotas?.salesInvoices || 30) + Number(t.bonusSales || 0);
            return used >= Math.ceil(cap * 0.65) && t.status !== "converted";
          }).length,
          convertedTrials: trials.filter((t) => t.status === "converted").length,
          totalChats: Number(chatCount[0]?.cnt || 0),
        },
        leads,
        trials,
        videos: await this.listVideos(false),
      };
    },
  };
}

export function createDatabase(options = {}) {
  if (options.localFilePath) {
    return createLocalFileDb(options.localFilePath);
  }
  if (process.env.MYSQL_HOST && process.env.MYSQL_USER && process.env.MYSQL_DATABASE) {
    return createMysqlDb();
  }
  return createLocalFileDb();
}
