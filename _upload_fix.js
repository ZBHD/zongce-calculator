const { Client } = require('ssh2');
const path = require('path');
const conn = new Client();
conn.on('ready', () => {
  conn.sftp((err, sftp) => {
    if (err) throw err;
    const files = [
      ['D:/zongce-calculator_stable_version/client/src/components/mobile/CounselorMobileHome.vue', '/www/wwwroot/zongce/client/src/components/mobile/CounselorMobileHome.vue'],
      ['D:/zongce-calculator_stable_version/client/src/views/MobileApp.vue', '/www/wwwroot/zongce/client/src/views/MobileApp.vue'],
    ];
    let i = 0;
    function next() {
      if (i >= files.length) {
        sftp.end();
        console.log('上传完成，构建中...');
        conn.exec('cd /www/wwwroot/zongce/client && npm run build && cp -r dist/* /www/wwwroot/personal_website/project/zongce/', (err, stream) => {
          stream.on('data', d => process.stdout.write(d));
          stream.stderr.on('data', d => process.stdout.write(d));
          stream.on('close', () => { console.log('完成'); conn.end(); });
        });
        return;
      }
      const [local, remote] = files[i++];
      sftp.fastPut(local, remote, err => {
        if (err) { console.error('上传失败:', local, err.message); conn.end(); return; }
        console.log('上传:', path.basename(local));
        next();
      });
    }
    next();
  });
}).connect({host:'123.56.5.107',port:22,username:'root',password:'X29NsYIW3qh4@Mar6fUQSoY3WG4hM'});
