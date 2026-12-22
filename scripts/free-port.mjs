// Prints the first free port at or above the one given (default 3100).
// Never touches servers that are already running.
import net from "node:net";

const FIRST = Number(process.argv[2]) || 3100;
const LAST = FIRST + 399;

// Windows can allow overlapping listens on one port, so ask whether anything answers
function answers(port, host) {
  return new Promise((resolve) => {
    const socket = net.connect({ port, host });
    const done = (result) => {
      socket.destroy();
      resolve(result);
    };
    socket.setTimeout(1000, () => done(true)); // no reply: assume in use
    socket.once("connect", () => done(true));
    socket.once("error", () => done(false));
  });
}

// Listen the same way Next.js does, which also catches servers on other addresses
function canListen(port) {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once("error", () => resolve(false));
    server.listen(port, () => server.close(() => resolve(true)));
  });
}

async function isFree(port) {
  const inUse = await Promise.all([answers(port, "127.0.0.1"), answers(port, "::1")]);
  return !inUse.includes(true) && (await canListen(port));
}

let port = FIRST;
while (port <= LAST && !(await isFree(port))) port++;
if (port > LAST) {
  console.error(`No free port between ${FIRST} and ${LAST}.`);
  process.exit(1);
}
console.log(port);
