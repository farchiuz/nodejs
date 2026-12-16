#!/usr/bin/env node
const net = require('net');
const readline = require('readline');
const assert = require('assert');

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '127.0.0.1';
const TIMEOUT_MS = Number(process.env.TIMEOUT_MS) || 5 * 60 * 1000;

// ============================================================================
// LOGICA DI PROTOCOLLO E STATO GLOBALE
// ============================================================================

const stats = {
    totalConnections: 0,
    activeConnections: 0,
    totalBytesReceived: 0,
    totalBytesSent: 0,
    startTime: Date.now()
};

const clients = new Set();

function formattaStats() {
    const uptime = Math.floor((Date.now() - stats.startTime) / 1000);
    return [
        'Statistiche Server:',
        `  Connessioni totali: ${stats.totalConnections}`,
        `  Connessioni attive: ${stats.activeConnections}`,
        `  Bytes ricevuti: ${stats.totalBytesReceived}`,
        `  Bytes inviati: ${stats.totalBytesSent}`,
        `  Uptime: ${uptime} secondi`
    ].join('\n');
}

function invia(socket, testo, chiudi = false) {
    if (socket.destroyed) return;
    const dati = testo + '\n';
    stats.totalBytesSent += Buffer.byteLength(dati, 'utf8');

    if (chiudi) {
        socket.end(dati);
    } else {
        socket.write(dati);
    }
}

function rispondi(riga) {
    const comando = riga.trim().toLowerCase();

    switch (comando) {
        case 'help':
            return {
                testo: [
                    'Comandi disponibili:',
                    '  help  - Mostra questo messaggio',
                    '  stats - Mostra statistiche server',
                    '  quit  - Disconnetti dal server'
                ].join('\n')
            };
        case 'stats':
            return { testo: formattaStats() };
        case 'quit':
        case 'exit':
            return { testo: 'Arrivederci!', chiudi: true };
        default:
            return { testo: `Echo: ${riga}` };
    }
}

// ============================================================================
// MODALITÀ SERVER
// ============================================================================

function avviaServer() {
    const server = net.createServer((socket) => {
        const clientId = `${socket.remoteAddress}:${socket.remotePort}`;

        stats.totalConnections++;
        stats.activeConnections++;
        clients.add(socket);

        console.log(`[+] Connesso: ${clientId} (Attive: ${stats.activeConnections})`);

        invia(
            socket,
            `Benvenuto nell'Echo Server!\nIl tuo ID è: ${clientId}\nScrivi 'help' per i comandi.`
        );

        socket.setTimeout(TIMEOUT_MS);

        socket.on('data', (chunk) => {
            stats.totalBytesReceived += chunk.length;
        });

        const righe = readline.createInterface({
            input: socket,
            crlfDelay: Infinity
        });

        righe.on('line', (riga) => {
            if (riga.trim() === '') return;
            const { testo, chiudi } = rispondi(riga);
            invia(socket, testo, Boolean(chiudi));
        });

        socket.on('timeout', () => {
            console.log(`[!] Timeout inattività per ${clientId}`);
            invia(socket, 'Timeout - connessione chiusa per inattività', true);
        });

        socket.on('error', (err) => {
            console.error(`[ERRORE] Socket ${clientId}: ${err.message}`);
        });

        socket.on('close', () => {
            righe.close();
            clients.delete(socket);
            stats.activeConnections--;
            console.log(`[-] Disconnesso: ${clientId} (Attive: ${stats.activeConnections})`);
        });
    });

    server.on('error', (err) => {
        if (err.code === 'EADDRINUSE') {
            console.error(`Errore: Porta ${PORT} già in uso!`);
            process.exit(1);
        } else {
            console.error(`Errore del server: ${err.message}`);
        }
    });

    server.listen(PORT, '0.0.0.0', () => {
        console.log(`Server TCP in ascolto su 0.0.0.0:${PORT}`);
        console.log(`Test con: telnet localhost ${PORT} oppure ./echo-tcp.js --client`);
    });

    process.on('SIGINT', () => {
        console.log('\nRicevuto SIGINT - chiusura server...');
        console.log(formattaStats());

        for (const socket of clients) {
            invia(socket, 'Server in chiusura. Arrivederci!', true);
        }

        server.close(() => {
            console.log('Server chiuso correttamente');
            process.exit(0);
        });

        setTimeout(() => {
            clients.forEach((socket) => socket.destroy());
        }, 2000).unref();
    });
}

// ============================================================================
// MODALITÀ CLIENT INTERATTIVO
// ============================================================================

function avviaClient() {
    const client = net.createConnection({ host: HOST, port: PORT }, () => {
        console.log(`Connesso a ${HOST}:${PORT}`);
    });

    client.on('data', (chunk) => {
        process.stdout.write(chunk.toString('utf8'));
    });

    client.on('end', () => {
        console.log('\nConnessione chiusa dal server.');
        process.exit(0);
    });

    client.on('error', (err) => {
        console.error(`\nErrore di connessione: ${err.message}`);
        process.exit(1);
    });

    const rl = readline.createInterface({
        input: process.stdin,
        output: process.stdout,
        prompt: ''
    });

    rl.on('line', (line) => {
        if (!client.destroyed) {
            client.write(line + '\n');
        }
    });

    rl.on('SIGINT', () => {
        client.end('quit\n');
    });
}

// ============================================================================
// TEST UNITARI INTEGRATI
// ============================================================================

function eseguiTest() {
    assert.strictEqual(rispondi('Hello').testo, 'Echo: Hello');
    assert.strictEqual(rispondi('Ciao àèì 👋').testo, 'Echo: Ciao àèì 👋');
    assert.strictEqual(rispondi('QUIT').chiudi, true);
    assert.strictEqual(rispondi('  exit  ').chiudi, true);
    assert.ok(rispondi('HeLp').testo.startsWith('Comandi disponibili:'));
    assert.ok(rispondi('STATS').testo.startsWith('Statistiche Server:'));
    console.log('✅ Tutti i test logici superati con successo!');
}

// ============================================================================
// ENTRYPOINT CLI
// ============================================================================

const arg = process.argv[2];

if (arg === '--client' || arg === '-c') {
    avviaClient();
} else if (arg === '--test' || arg === '-t') {
    eseguiTest();
} else {
    avviaServer();
}
