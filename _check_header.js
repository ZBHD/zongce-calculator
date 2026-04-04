const { Client } = require('ssh2');
const conn = new Client();
conn.on('ready', () => {
  conn.exec('curl -sI -H "Authorization: Bearer $(cd /www/wwwroot/zongce && node -e \'const jwt=require(\"./server/node_modules/jsonwebtoken\"); console.log(jwt.sign({id:1,role:\"class_committee\",class_name:\"25级网络2班\"},process.env.JWT_SECRET||\"secret\"))\'  2>/dev/null)" "http://localhost/project/zongce/api/export/ranking/1?class_name=25%E7%BA%A7%E7%BD%91%E7%BB%9C2%E7%8F%AD" 2>&1 | grep -i content-disposition', (err, stream) => {
    stream.on('data', d => process.stdout.write(d));
    stream.stderr.on('data', d => process.stdout.write(d));
    stream.on('close', () => conn.end());
  });
}).connect({host:'123.56.5.107',port:22,username:'root',password:'X29NsYIW3qh4@Mar6fUQSoY3WG4hM'});
