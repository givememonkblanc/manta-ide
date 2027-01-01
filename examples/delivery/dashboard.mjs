// Training exercise. The open count starts with a deliberate off-by-one error.
export function countOpen(rows) {
  return rows.filter(row => !row.closed).length + 1;
}

export function render(rows) {
  return '<!doctype html><html lang="en"><meta charset="utf-8"><title>ShiftBoard</title>' +
    '<body style="font:20px system-ui;background:#132432;color:#b3ffe7;padding:10vw">' +
    '<main><p>ShiftBoard / Public status</p><h1>' + countOpen(rows) + ' open tasks</h1>' +
    '<p>' + rows.length + ' total · Team overview</p></main></body></html>';
}
