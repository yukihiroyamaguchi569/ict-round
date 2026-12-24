// Attached to the inquiry form's response sheet. It tells a watcher whether a new response has
// arrived: only the row, time and kind of the last one, never what was written.
// The form-submit trigger records them; the web app returns the record and never opens the sheet
// (getActiveSpreadsheet is not available to a web app, and opening by ID needs access to every sheet).

var SHEET_NAME = 'フォームの回答 1';
var KNOWN_KINDS = ['質問・使い方', 'ご意見・ご要望', '不具合報告', 'ユーザー会に参加希望'];
var OTHER_KIND = 'その他';
var RECORD_KEY = 'lastResponse';

// rows: [timestamp, kind] of each response, from row 2 down.
// The form's "other" choice is free text, so any kind not on the list becomes OTHER_KIND.
function lastResponse(rows) {
  for (var i = rows.length - 1; i >= 0; i--) {
    var time = rows[i][0];
    if (time instanceof Date) {
      var kind = rows[i][1];
      return {
        last: i + 2,
        time: Utilities.formatDate(time, 'Asia/Tokyo', "yyyy-MM-dd'T'HH:mm:ssXXX"),
        kind: KNOWN_KINDS.indexOf(kind) >= 0 ? kind : OTHER_KIND,
      };
    }
  }
  return { last: 0, time: null, kind: null };
}

// Form-submit trigger. The lock keeps an earlier response from overwriting a later one.
function recordLastResponse() {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_NAME);
    if (!sheet) throw new Error('response sheet not found');
    var count = sheet.getLastRow() - 1;
    var rows = count > 0 ? sheet.getRange(2, 1, count, 2).getValues() : [];
    PropertiesService.getScriptProperties().setProperty(RECORD_KEY, JSON.stringify(lastResponse(rows)));
  } finally {
    lock.releaseLock();
  }
}

// Run once from the editor: records the current state and installs the trigger. Safe to run again.
// eslint-disable-next-line no-unused-vars -- run from the Apps Script editor
function setup() {
  recordLastResponse();
  var installed = ScriptApp.getProjectTriggers().some(function (t) {
    return t.getHandlerFunction() === 'recordLastResponse';
  });
  if (!installed) {
    ScriptApp.newTrigger('recordLastResponse').forSpreadsheet(SpreadsheetApp.getActiveSpreadsheet()).onFormSubmit().create();
  }
}

// eslint-disable-next-line no-unused-vars -- called by Apps Script for a GET request
function doGet() {
  var record = PropertiesService.getScriptProperties().getProperty(RECORD_KEY);
  return ContentService.createTextOutput(record || JSON.stringify({ error: 'not set up' }))
    .setMimeType(ContentService.MimeType.JSON);
}
