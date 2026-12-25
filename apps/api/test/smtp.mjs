import { createServer } from 'node:net';
import { createInterface } from 'node:readline';

/** Un faux serveur SMTP. mails garde ce qu'il a reçu ; une adresse « inconnu » est refusée. */
export async function fakeSmtp() {
  const mails = [];
  const server = createServer((socket) => {
    const say = (line) => socket.write(`${line}\r\n`);
    let content;
    say('220 secours');
    createInterface({ input: socket }).on('line', (line) => {
      if (content) {
        if (line !== '.') return content.push(line);
        mails.push(content.join('\n'));
        content = undefined;
        return say('250 reçu');
      }
      const command = line.slice(0, 4).toUpperCase();
      if (command === 'AUTH') return say(server.locked ? '535 mot de passe refusé' : '235 bonjour');
      if (command === 'RCPT' && line.includes('inconnu')) return say(`550 ${line.slice(8)} inconnu`);
      if (command === 'DATA') {
        content = [];
        return say('354 écrivez');
      }
      if (command === 'QUIT') return socket.end('221 au revoir\r\n');
      say(command === 'EHLO' ? '250-secours\r\n250 AUTH PLAIN' : '250 oui');
    });
    socket.on('error', () => {});
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = `smtp://moi:secret@127.0.0.1:${server.address().port}`;
  return { mails, url, lock: (locked) => (server.locked = locked), close: () => server.close() };
}
