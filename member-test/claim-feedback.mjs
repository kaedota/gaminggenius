// The global sign-in banner changes on window focus. Keep the result beside
// the form, scoped to the current submission and never echo free-form text.
const messages = {
  id: ["请填写选手 ID，例如 GG-0001。", "Enter a Player ID, for example GG-0001."],
  evidence: ["请填写 1–500 字的核对说明，例如参赛日期及赛事名称。", "Enter 1–500 characters, such as the event name and date."],
  busy: ["正在更新账号，请稍后再提交。", "Your account is refreshing. Please try again in a moment."],
  sending: ["正在提交认领申请…", "Submitting your profile claim…"],
  pending: ["认领申请已收到，等待 GG 审核。", "Claim received. Awaiting GG review."],
  received: ["认领申请已收到，请查看下方认领状态。", "Claim received. Check Claim status below."],
  stale: ["认领申请已收到，状态暂时无法更新。请稍后刷新，无需再次提交。", "Claim received. Could not refresh the status. Refresh later without resubmitting."],
  unavailable: ["这个 ID 暂时无法认领。请核对编号。新上榜的选手请等几分钟再试，仍无法认领请联系 GG 核对档案。", "This profile is unavailable. Check the Player ID. If it just appeared on the leaderboard, wait a few minutes and retry. Otherwise, contact GG."],
  missing: ["未找到可认领的选手档案。请先在上方搜索名字，选择正确的 GG ID 后再提交。", "No claimable profile found. Search for the player above and select the correct GG ID."],
  offline: ["网络连接中断，无法确认是否提交成功。请恢复网络后先查看认领状态。", "Network error. Submission unconfirmed. Reconnect and check Claim status before retrying."],
  access: ["会员访问尚未开通或已停用，请联系 GG。", "Member access is unavailable. Please contact GG."],
  auth: ["请重新登录，再查看认领状态。", "Please sign in again and check Claim status."],
  email: ["请先验证邮箱。", "Verify your email before submitting a claim."],
  mfa: ["请先完成账号的双重验证。", "Complete two-factor verification first."],
  limit: ["提交过于频繁。请先核对认领状态，稍后再试。", "Too many attempts. Check Claim status and try again later."],
  unknown: ["无法确认提交结果。请先刷新并查看认领状态，再决定是否重试。", "Submission unconfirmed. Refresh and check Claim status before trying again."],
};

function failure(error) {
  const message = error?.message || "";
  if (/PLAYER_NOT_AVAILABLE|PLAYER_ALREADY_BOUND/.test(message)) return "unavailable";
  if (/REASON_1_TO_500_CHARACTERS|claims_evidence_short_check/.test(message)) return "evidence";
  if (/PILOT_CLOSED/.test(message)) return "access";
  if (/failed to fetch|network|load failed|timeout|timed out/i.test(message)) return "offline";
  if (/EMAIL_VERIFICATION_REQUIRED/.test(message)) return "email";
  if (/MFA_REQUIRED/.test(message)) return "mfa";
  if (/AUTH_REQUIRED|JWT|expired/i.test(message)) return "auth";
  if (/RATE_LIMITED/.test(message)) return "limit";
  return "unknown";
}

export function mountClaimForm({ $, perform, isBusy, rpc, loadAccount, onIdEdit, isListed }) {
  const form = $("claim-form"), id = $("claim-id"), evidence = $("claim-evidence");
  const notice = $("claim-notice");
  let revision = 0, result;
  function render() {
    const en = document.documentElement.lang === "en";
    notice.textContent = result ? result.prefix + messages[result.key][en ? 1 : 0] : "";
    notice.className = result?.error ? "notice status-error" : "notice";
    notice.hidden = !result;
  }
  function show(key, error = false, playerId = "") {
    result = { key, error, prefix: /^GG-\d{1,20}$/.test(playerId) ? playerId + " · " : "" };
    render();
  }
  function clear() {
    revision++;
    result = undefined;
    render();
  }
  window.addEventListener("gg-language-change", render);
  id.addEventListener("input", () => { clear(); onIdEdit(); });
  evidence.addEventListener("input", clear);
  // Native required/maxlength checks happen before the submit event.
  id.addEventListener("invalid", () => show("id", true));
  evidence.addEventListener("invalid", () => show(id.validity.valid ? "evidence" : "id", true));
  form.onsubmit = (event) => {
    event.preventDefault();
    if (isBusy()) {
      if (result?.key !== "sending") show("busy", true);
      return;
    }
    const playerId = id.value.trim().replace(/^gg-(?=\d+$)/i, "GG-"), note = evidence.value.trim();
    if (!playerId || playerId.length > 40) { show("id", true); id.focus(); return; }
    if (!note || note.length > 500) { show("evidence", true); evidence.focus(); return; }
    const request = ++revision;
    show("sending");
    return perform(async () => {
      let claimId;
      try {
        claimId = await rpc("gg_claim", { p_player_id: playerId, p_evidence: note });
      } catch (error) {
        if (revision === request) {
          const reason = failure(error);
          show(reason === "unavailable" && isListed?.(playerId) === false ? "missing" : reason, true, playerId);
        }
        throw error; // Keep the existing session and MFA handling.
      }
      if (revision === request) evidence.value = "";
      let dashboard;
      try {
        dashboard = await loadAccount();
      } catch (error) {
        if (revision === request) show("stale", true);
        throw error;
      }
      if (revision !== request) return;
      const claim = dashboard?.claims?.find(row => row.id === claimId);
      if (!claim) show("stale", true);
      else show(claim.status === "pending" ? "pending" : "received", false, claim.player_id);
    });
  };
  return { clear };
}
