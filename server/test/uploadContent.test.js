const fs = require('fs');
const os = require('os');
const path = require('path');

const { validateFileContent } = require('../src/middleware/upload');

function runValidation(originalname, bytes) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zongce-upload-'));
  const filePath = path.join(dir, `stored${path.extname(originalname)}`);
  fs.writeFileSync(filePath, bytes);
  const req = { file: { originalname, path: filePath } };
  const result = { statusCode: 200, body: null };
  const res = {
    status(code) { result.statusCode = code; return this; },
    json(body) { result.body = body; return this; },
  };
  return validateFileContent(req, res, () => { result.next = true; })
    .then(() => ({ ...result, exists: fs.existsSync(filePath), dir }));
}

describe('upload magic-byte and extension binding', () => {
  test('rejects a PDF uploaded with a PNG extension', async () => {
    const result = await runValidation('evidence.png', Buffer.from('%PDF-1.7\n')); 
    expect(result.statusCode).toBe(400);
    expect(result.next).toBeUndefined();
    expect(result.exists).toBe(false);
    fs.rmSync(result.dir, { recursive: true, force: true });
  });

  test('rejects random bytes uploaded as HEIC instead of skipping validation', async () => {
    const result = await runValidation('evidence.heic', Buffer.from('not-an-image'));
    expect(result.statusCode).toBe(400);
    expect(result.next).toBeUndefined();
    expect(result.exists).toBe(false);
    fs.rmSync(result.dir, { recursive: true, force: true });
  });

  test('metrics import parse route includes content validation middleware', () => {
    const route = require('../src/routes/metricsImport');
    const stack = route.stack.filter(layer => layer.route?.path === '/parse');
    expect(stack).toHaveLength(1);
    expect(stack[0].route.stack.length).toBeGreaterThanOrEqual(3);
  });

  test('metrics import converts multipart parser errors to a client error', () => {
    const route = require('../src/routes/metricsImport');
    const errorLayer = route.stack.find(layer => layer.handle?.length === 4);
    expect(errorLayer).toBeDefined();
    const result = { statusCode: 200, body: null };
    const res = {
      status(code) { result.statusCode = code; return this; },
      json(body) { result.body = body; return this; },
    };
    errorLayer.handle(new Error('Unexpected field'), {}, res, () => {});
    expect(result.statusCode).toBe(400);
    expect(result.body.success).toBe(false);
  });

  test('accepts a real 1x1 PNG payload', async () => {
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
    const result = await runValidation('evidence.png', png);
    expect(result.next).toBe(true);
    expect(result.statusCode).toBe(200);
    expect(result.exists).toBe(true);
    fs.rmSync(result.dir, { recursive: true, force: true });
  });

  test('accepts a valid HEIC file-type brand', async () => {
    const heic = Buffer.alloc(32);
    heic.writeUInt32BE(24, 0); heic.write('ftyp', 4); heic.write('heic', 8);
    const result = await runValidation('evidence.heic', heic);
    expect(result.next).toBe(true);
    expect(result.statusCode).toBe(200);
    expect(result.exists).toBe(true);
    fs.rmSync(result.dir, { recursive: true, force: true });
  });
});
