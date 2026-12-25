/** Les parties utiles d'un email en MIME, tel que nodemailer l'écrit. */
export function read(raw) {
  const decode = (body, encoding) =>
    encoding === 'base64'
      ? Buffer.from(body, 'base64').toString()
      : Buffer.from(
          body.replace(/=\r\n/g, '').replace(/=([0-9A-F]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16))),
          'latin1',
        ).toString();
  const [head] = raw.split('\r\n\r\n', 1);
  const header = (name) =>
    head
      .replace(/\r\n[ \t]+/g, ' ')
      .match(new RegExp(`^${name}: (.*)$`, 'im'))?.[1]
      .replace(/\?= =\?/g, '?==?')
      .replace(/=\?UTF-8\?([QB])\?(.*?)\?=/gi, (_, kind, value) =>
        decode(value.replaceAll('_', ' '), kind.toUpperCase() === 'B' ? 'base64' : 'quoted'),
      );
  const part = (type) => {
    const found = raw.match(
      new RegExp(`Content-Type: ${type}[^\\r]*\\r\\nContent-Transfer-Encoding: (\\S+)\\r\\n\\r\\n([\\s\\S]*?)\\r\\n--`),
    );
    return found && decode(found[2], found[1]).trim();
  };
  return {
    from: header('From'),
    to: header('To'),
    replyTo: header('Reply-To'),
    unsubscribe: header('List-Unsubscribe'),
    subject: header('Subject'),
    text: part('text/plain'),
    html: part('text/html'),
    raw,
  };
}
