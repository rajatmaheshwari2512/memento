import { spawn } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const LONG_SIDE = { '1K': 1024, '2K': 2048, '4K': 4096 };
const MAX_BODY = 40 * 1024 * 1024;

const read = async (req) => {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw new Error('too large');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
};

const reply = (res, status, body) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));

const run = (command, args) =>
  new Promise((resolve, reject) => {
    const child = spawn(command, args);
    const out = [];
    let errors = '';
    child.stdout.on('data', (chunk) => out.push(chunk));
    child.stderr.on('data', (chunk) => (errors += chunk));
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve(Buffer.concat(out)) : reject(new Error(`${command}: ${errors.slice(-300)}`))));
  });

const edit = async (photo, size, wrongShape) => {
  const folder = await mkdtemp(join(tmpdir(), 'fake-gemini-'));
  const input = join(folder, 'input');
  try {
    const decoded = join(folder, 'decoded.png');
    await writeFile(input, photo);
    await run('ffmpeg', ['-v', 'error', '-i', input, '-frames:v', '1', '-update', '1', decoded]);
    const probe = await run('ffprobe', ['-v', 'error', '-show_entries', 'stream=width,height', '-of', 'json', decoded]);
    const { width, height } = JSON.parse(probe.toString()).streams[0];
    const long = LONG_SIDE[size] ?? 2048;
    const scale = long / Math.max(width, height);
    const block = (n) => Math.max(16, Math.round((n * scale) / 16) * 16);
    const out = wrongShape ? { width: long, height: long } : { width: block(width), height: block(height) };
    const left = Math.round(width * 0.003);
    const top = Math.round(height * 0.004);
    const filters = [
      `crop=${width - 2 * left}:${height - 2 * top}:${left}:${top}`,
      `scale=${out.width}:${out.height}`,
      'hue=h=150:s=1.6:b=0.5',
      'boxblur=1:1',
    ].join(',');
    return await run('ffmpeg', ['-v', 'error', '-i', decoded, '-vf', filters, '-frames:v', '1', '-c:v', 'mjpeg', '-q:v', '3', '-f', 'image2', 'pipe:1']);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
};

createServer(async (req, res) => {
  if (req.method !== 'POST' || !req.url.startsWith('/v1beta/interactions')) return reply(res, 404, {});
  try {
    const body = await read(req);
    const text = body.input.find((part) => part.type === 'text')?.text ?? '';
    const images = body.input.filter((part) => part.type === 'image');
    const size = body.response_format?.image_size;
    console.log(JSON.stringify({ size, images: images.length, imageBytes: images.map((i) => Math.round((i.data.length * 3) / 4)), instruction: text.slice(-90) }));
    const result = await edit(Buffer.from(images[0].data, 'base64'), size, text.includes('WRONG SHAPE'));
    reply(res, 200, { status: 'completed', steps: [{ type: 'model_output', content: [{ type: 'image', mime_type: 'image/jpeg', data: result.toString('base64') }] }] });
  } catch (error) {
    console.error(error);
    reply(res, 400, { error: { message: String(error) } });
  }
}).listen(9911, '0.0.0.0', () => console.log('fake Gemini on :9911'));
