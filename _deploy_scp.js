#!/usr/bin/env node
const { Client } = require('ssh2');
const fs = require('fs');
const path = require('path');

const HOST = '123.56.5.107';
const USER = 'root';
const REMOTE_BASE = '/www/wwwroot/zongce';
const DEPLOY_DIR = '/www/wwwroot/personal_website/project/zongce';

function getPassword() {
  // 优先读取命令行参数 --password=xxx
  const arg = process.argv.find(a => a.startsWith('--password='));
  if (arg) return Promise.resolve(arg.slice('--password='.length));
  // 否则读取环境变量 SSH_PASS
  if (process.env.SSH_PASS) return Promise.resolve(process.env.SSH_PASS);
  // fallback: readline
  const readline = require('readline');
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise(resolve => {
    rl.question('请输入服务器密码: ', ans => {
      rl.close();
      resolve(ans);
    });
  });
}

function walkDir(dir) {
  const results = [];
  let items;
  try { items = fs.readdirSync(dir); } catch(e) { return results; }
  for (const item of items) {
    if (item === 'node_modules' || item === 'dist' || item === '.git') continue;
    const full = path.join(dir, item);
    const stat = fs.statSync(full);
    if (stat.isDirectory()) {
      results.push(...walkDir(full));
    } else {
      results.push(full);
    }
  }
  return results;
}

const madeDir = new Set();
function mkdirpSftp(sftp, dir) {
  const parts = dir.split('/').filter(Boolean);
  let current = '';
  const tasks = [];
  for (const part of parts) {
    current += '/' + part;
    if (!madeDir.has(current)) {
      const d = current;
      tasks.push(d);
      madeDir.add(d);
    }
  }
  return tasks.reduce((p, d) => p.then(() => new Promise(resolve => {
    sftp.mkdir(d, () => resolve());
  })), Promise.resolve());
}

function uploadDir(sftp, localDir, remoteDir) {
  const files = walkDir(localDir);
  console.log('  文件数:', files.length);
  let i = 0;
  function next() {
    if (i >= files.length) return Promise.resolve();
    const localFile = files[i++];
    const rel = path.relative(localDir, localFile).replace(/\\/g, '/');
    const remoteFile = remoteDir + '/' + rel;
    const remoteParent = remoteFile.substring(0, remoteFile.lastIndexOf('/'));
    return mkdirpSftp(sftp, remoteParent).then(() => new Promise((resolve, reject) => {
      sftp.fastPut(localFile, remoteFile, err => {
        if (err) return reject(new Error(remoteFile + ': ' + err.message));
        if (i % 20 === 0) process.stdout.write('.');
        resolve();
      });
    })).then(next);
  }
  return next().then(() => console.log());
}

function execRemote(conn, cmd) {
  return new Promise((resolve, reject) => {
    conn.exec(cmd, (err, stream) => {
      if (err) return reject(err);
      stream.on('data', d => process.stdout.write(d));
      stream.stderr.on('data', d => process.stderr.write(d));
      stream.on('close', code => resolve(code));
    });
  });
}

(async () => {
  const password = await getPassword();

  const conn = new Client();
  await new Promise((resolve, reject) => {
    conn.on('ready', resolve);
    conn.on('error', reject);
    conn.connect({ host: HOST, port: 22, username: USER, password });
  });
  console.log('[OK] SSH 连接成功');

  const sftp = await new Promise((resolve, reject) => {
    conn.sftp((err, s) => err ? reject(err) : resolve(s));
  });

  const localBase = 'D:/zongce-calculator_stable_version';

  console.log('\n[1/4] 上传 client/ ...');
  await uploadDir(sftp, path.join(localBase, 'client'), REMOTE_BASE + '/client');

  console.log('\n[2/4] 上传 server/ ...');
  await uploadDir(sftp, path.join(localBase, 'server'), REMOTE_BASE + '/server');

  sftp.end();

  console.log('\n[3/4] 写入 .env 并构建前端...');
  const envContent = 'PORT=3000\nDB_HOST=localhost\nDB_USER=root\nDB_PASSWORD=Z3UTdg3@FDVJO&B7PEteHDZe!ieS2YgemF\nDB_NAME=zongce_db\nJWT_SECRET=Z3UTdg3@FDVJO&B7PEteHDZe!ieS2YgemF';
  const buildCmd = [
    'cd ' + REMOTE_BASE,
    'printf \'%s\' \'' + envContent + '\' > server/.env',
    "echo 'VITE_API_URL=/project/zongce/api' > client/.env",
    'cd client',
    'npm install --legacy-peer-deps',
    'npm run build',
    'cp -r dist/* ' + DEPLOY_DIR + '/'
  ].join(' && ');

  await execRemote(conn, buildCmd);

  console.log('\n[4/4] 重启后端...');
  await execRemote(conn, 'pm2 restart zongce-server --update-env');

  console.log('\n✓ 部署完成！');
  conn.end();
})().catch(err => {
  console.error('\n[ERROR]', err.message);
  process.exit(1);
});
