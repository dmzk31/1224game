/**
 * 拯救小羊｜Google Apps Script 後端
 * 綁定使用者提供的「1224game」Google 試算表。
 * 實際部署前，不會修改該試算表。
 */
const SHEEP_SHEET_ID = '1A1gd51rnQTu0CPc_H0pfP_AcVP_-CNPEd7zyEtHTNkI';
const SHEEP_SHEET_NAME = '工作表1';
const SHEEP_HEADERS = [
  '提交時間', '回覆編號', '我會參加', '我會邀人（人數）',
  '照顧區', '大區', '姓名', '擊退野狼數', '遊戲秒數'
];

function doGet() {
  const url = ScriptApp.getService().getUrl() || '';
  const html = HtmlService.createHtmlOutputFromFile('Index');
  // Index.html 內的分享 URL 使用部署網址，不使用 Google 的 iframe 暫時網址。
  const replacement = JSON.stringify(url).slice(1, -1);
  return HtmlService.createHtmlOutput(html.getContent().replace('__SHEEP_CANONICAL_URL__', replacement))
    .setTitle('拯救小羊｜12/24 青職福音聚會')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, maximum-scale=1, viewport-fit=cover');
}

/**
 * 遊戲勝利後回覆：按同一個匿名回覆編號覆蓋同一行，避免重複點擊重複新增。
 * 這是公開網頁，不具備 LINE 使用者身分驗證；資料請於管理時自行複核。
 */
function saveResponse(input) {
  if (!input || typeof input !== 'object') throw new Error('回覆內容不完整');
  const id = String(input.submissionId || '').trim();
  if (!/^[A-Za-z0-9-]{10,90}$/.test(id)) throw new Error('回覆編號錯誤');
  if (input.attend !== '會' && input.attend !== '不會') throw new Error('請回答是否會參加');
  const invited = toInt_(input.inviteCount, 0, 99, '邀請人數');
  const attending = input.attend === '會';
  const zone = attending ? safeText_(input.careZone, 40) : '';
  const district = attending ? safeText_(input.district, 40) : '';
  const name = attending ? safeText_(input.fullName, 40) : '';
  if (attending && !(zone && district && name)) throw new Error('請填寫照顧區、大區、姓名');
  const wolves = toInt_(input.wolvesHit, 0, 999, '野狼數');
  const duration = toInt_(input.gameDuration, 0, 3600, '遊戲秒數');

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const ss = SpreadsheetApp.openById(SHEEP_SHEET_ID);
    const sheet = ss.getSheetByName(SHEEP_SHEET_NAME);
    if (!sheet) throw new Error('找不到工作表：' + SHEEP_SHEET_NAME);
    initHeader_(sheet);

    let targetRow = null;
    const last = sheet.getLastRow();
    if (last > 1) {
      const existing = sheet.getRange(2, 2, last - 1, 1)
        .createTextFinder(id).matchEntireCell(true).findNext();
      if (existing) targetRow = existing.getRow();
    }
    // 重送更新自己的回覆，並保留原始時間；首次送出記錄新時間。
    const firstDate = targetRow ? sheet.getRange(targetRow, 1).getValue() : new Date();
    const row = [firstDate, id, input.attend, invited, zone, district, name, wolves, duration];
    const writeRow = targetRow || (last + 1);
    sheet.getRange(writeRow, 1, 1, SHEEP_HEADERS.length).setValues([row]);
    return {ok:true, updated:Boolean(targetRow)};
  } finally {
    lock.releaseLock();
  }
}

function initHeader_(sheet) {
  const current = sheet.getRange(1, 1, 1, SHEEP_HEADERS.length).getValues()[0];
  if (current.every(v => v === '')) {
    sheet.getRange(1, 1, 1, SHEEP_HEADERS.length).setValues([SHEEP_HEADERS]);
    sheet.getRange(1, 1, 1, SHEEP_HEADERS.length)
      .setFontWeight('bold').setBackground('#dceee5');
    sheet.setFrozenRows(1);
  } else if (current.join('|') !== SHEEP_HEADERS.join('|')) {
    throw new Error('工作表第一列與預期欄位不一致，為避免覆蓋現有資料已停止寫入');
  }
}

function safeText_(value, maxLen) {
  let text = String(value == null ? '' : value).replace(/[\u0000-\u001f\u007f]/g, '').trim();
  if (text.length > maxLen) throw new Error('文字長度超過限制');
  // 防止使用者文字被 Google 試算表誤判為公式。
  if (/^[=+\-@]/.test(text)) text = "'" + text;
  return text;
}

function toInt_(value, min, max, title) {
  const number = Number(value);
  if (!Number.isInteger(number) || number < min || number > max || value === '') {
    throw new Error(title + '必須為 ' + min + '～' + max + ' 的整數');
  }
  return number;
}
