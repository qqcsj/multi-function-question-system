const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const context = { window: {}, TextDecoder };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../frontend-a/ai-v3.js'), 'utf8'), context);
const read = context.window.readAiEventStream;
function response(text, chunkSize = 1) {
  const bytes = new TextEncoder().encode(text);
  let offset = 0;
  return new Response(new ReadableStream({ pull(controller) {
    if (offset >= bytes.length) return controller.close();
    controller.enqueue(bytes.slice(offset, offset += chunkSize));
  } }));
}
test('split UTF-8 and CRLF frames preserve Chinese and terminal result', async () => {
  const events = [];
  await read(response('event: delta\r\ndata: {"text":"课堂🙂"}\r\n\r\nevent: done\r\ndata: {"answer":"已校验"}\r\n\r\n'),
    (event, data) => { events.push([event, data]); });
  assert.deepEqual(JSON.parse(JSON.stringify(events)), [['delta', { text: '课堂🙂' }], ['done', { answer: '已校验' }]]);
});
test('consumer can stop at done without rendering following data', async () => {
  const events = [];
  await read(response('event: done\ndata: {"answer":"完成"}\n\nevent: delta\ndata: {"text":"不应出现"}\n\n', 2048),
    (event, data) => { events.push(event); return event !== 'done'; });
  assert.deepEqual(events, ['done']);
});
test('incomplete trailing frame never becomes a confirmed answer', async () => {
  const events = [];
  await read(response('event: delta\ndata: {"text":"暂定"}\n\nevent: done\ndata: {"answer":"未结束"}'),
    event => events.push(event));
  assert.deepEqual(events, ['delta']);
});
test('malformed result rejects so caller can discard provisional text', async () => {
  await assert.rejects(read(response('event: done\ndata: {broken}\n\n'), () => {}));
});
test('server error remains distinct from a completed answer', async () => {
  const events = [];
  await read(response('event: delta\ndata: {"text":"临时"}\n\nevent: error\ndata: {"code":"invalid_citation","discard_partial":true}\n\n'),
    (event, data) => { events.push(event); if (event === 'error') assert.equal(data.discard_partial, true); });
  assert.deepEqual(events, ['delta', 'error']);
});
