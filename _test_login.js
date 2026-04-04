const { Client } = require('ssh2');
const conn = new Client();
conn.on('ready', () => {
  const cmd = `curl -s -X POST http://localhost:3000/api/auth/login -H 'Content-Type: application/json' -d '{ "student_id": "admin", "password": "admin123" }'`;
  conn.exec(cmd, (err, stream) => {
    stream.on('data', d => process.stdout.write(d));
    stream.stderr.on('data', d => process.stdout.write(d));
    stream.on('close', () => conn.end());
  });
}).connect({host:'123.56.5.107',port:22,username:'root',password:'X29NsYIW3qh4@Mar6fUQSoY3WG4hM'});
