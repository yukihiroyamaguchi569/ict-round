// Web app attached to the inquiry form's response sheet. It tells a watcher whether a new
// response has arrived: only the row, time and kind of the last one, never what was written.

var SHEET_NAME = 'フォームの回答 1';
var KNOWN_KINDS = ['質問・使い方', 'ご意見・ご要望', '不具合報告', 'ユーザー会に参加希望'];
var OTHER_KIND = 'その他';

// rows: [timestamp, kind] of each response, from row 2 down.
// The form's "other" choice is free text, so any kind not on the list is returned as OTHER_KIND.
function lastResponse(rows) {
  for (var i = rows.length - 1; i >= 0; i--) {
    var time = rows[i][0];
    if (time instanceof Date) {
      var kind = rows[i][1];
      return { row: i + 2, time: time.toISOString(), kind: KNOWN_KINDS.indexOf(kind) >= 0 ? kind : OTHER_KIND };
    }
  }
  return { row: 0, time: null, kind: null };
}

function doGet() {
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_NAME);
  if (!sheet) throw new Error('response sheet not found');
  var count = sheet.getLastRow() - 1;
  // Columns A (timestamp) and B (kind) only: the other columns are never read.
  var rows = count > 0 ? sheet.getRange(2, 1, count, 2).getValues() : [];
  return ContentService.createTextOutput(JSON.stringify(lastResponse(rows)))
    .setMimeType(ContentService.MimeType.JSON);
}
