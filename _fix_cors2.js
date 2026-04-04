const { Client } = require('ssh2');
const conn = new Client();
conn.on('ready', () => {
  const envContent = `PORT=3000\nDB_HOST=localhost\nDB_USER=root\nDB_PASSWORD=Z3UTdg3@FDVJO&B7PEteHDZe!ieS2YgemF\nDB_NAME=zongce_db\nJWT_SECRET=Z3UTdg3@FDVJO&B7PEteHDZe!ieS2YgemF\nALLOWED_ORIGINS=http://123.56.5.107`;
  const cmd = `printf '%s\\n' '${envContent}' > /www/wwwroot/zongce/server/.env && cat /www/wwwroot/zongce/server/.env && pm2 restart zongce-server --update-env`;
  conn.exec(cmd, (err, stream) => {
    stream.on('data', d => process.stdout.write(d));
    stream.stderr.on('data', d => process.stdout.write(d));
    stream.on('close', () => conn.end());
  });
}).connect({host:'123.56.5.107',port:22,username:'root',password:'X29NsYIW3qh4@Mar6fUQSoY3WG4hM'});
