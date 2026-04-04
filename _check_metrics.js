const { Client } = require('ssh2');
const conn = new Client();
conn.on('ready', () => {
  const cmd = `printf '[client]\nuser=root\npassword=Z3UTdg3@FDVJO&B7PEteHDZe!ieS2YgemF\n' > /tmp/my.cnf && mysql --defaults-file=/tmp/my.cnf zongce_db -e "SELECT id, name, max_score, score_type FROM metrics WHERE max_score IS NULL LIMIT 10;" && rm /tmp/my.cnf`;
  conn.exec(cmd, (err, stream) => {
    stream.on('data', d => process.stdout.write(d));
    stream.stderr.on('data', d => process.stdout.write(d));
    stream.on('close', () => conn.end());
  });
}).connect({host:'123.56.5.107',port:22,username:'root',password:'X29NsYIW3qh4@Mar6fUQSoY3WG4hM'});
