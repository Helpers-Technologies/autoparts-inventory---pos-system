"use strict";

function assignedBranchId(user) {
  if (user?._terminalBranchId) return user._terminalBranchId;
  return user?.role === "owner" ? "" : user?.branchId || "";
}

function branchAccessAllowed(user, branchId) {
  const assigned = assignedBranchId(user);
  return Boolean(user && (!assigned || assigned === branchId));
}

function requireBranchAccess(user, branchId) {
  if (!branchAccessAllowed(user, branchId)) throw new Error("branch_access_denied");
}

function selectPostingShift(shifts, user, branchId, requestedId) {
  const matches = shift => shift.status === "open" && shift.cashierId === user.id &&
    branchAccessAllowed(user, branchId) && (!shift.branchId || shift.branchId === branchId);
  if (!requestedId) return shifts.find(matches)?.id;
  const shift = shifts.find(item => item.id === requestedId);
  if (!shift || !matches(shift)) throw new Error("shift_access_denied");
  return shift.id;
}

module.exports = { assignedBranchId, branchAccessAllowed, requireBranchAccess, selectPostingShift };
