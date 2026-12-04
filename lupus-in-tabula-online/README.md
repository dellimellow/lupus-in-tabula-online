# Lupus in Tabula Online

Prototipo multiplayer web con:
- stanze private e codice invito
- massimo 20 giocatori (minimo 5 per iniziare)
- nickname e avatar
- regolamento e quantità dei ruoli personalizzabili
- assegnazione casuale e ruolo visibile solo al proprietario
- fase notte/giorno gestita automaticamente
- chat comune diurna e chat dei lupi notturna
- azione notturna per lupi, veggente e guaritore
- votazione diurna e controllo delle condizioni di vittoria

## Avvio in locale

Serve Node.js 18 o superiore.

```bash
npm install
npm start
```

Apri http://localhost:3000. Per testare il multiplayer da più dispositivi sulla stessa rete, usa l'indirizzo LAN del computer che esegue il server e la porta 3000.

## Pubblicazione online

Carica il contenuto del progetto su un repository Git e crea un servizio web Node su un hosting che supporti WebSocket (ad esempio Render, Railway o Fly.io). Comando di avvio: `npm start`. La porta viene letta da `process.env.PORT`.

## Limiti di questa prima versione

- Le stanze sono conservate in memoria: se il server si riavvia, le partite vengono perse.
- Non c'è ancora autenticazione/account, database persistente o riconnessione con recupero della sessione.
- Il creatore della stanza è il gestore della configurazione, ma non è un narratore umano.
- Le abilità personalizzabili disponibili sono: nessuna, eliminazione, investigazione e protezione. Le abilità di ruolo più complesse (medium, cacciatore, amore, guardia, ecc.) richiedono l'aggiunta della relativa logica.
- Il codice è un prototipo da testare prima di usarlo in partite pubbliche. Non è stato sottoposto ad audit di sicurezza.

## Personalizzare i ruoli

Nella lobby il creatore può modificare nome, squadra, quantità e abilità di ogni ruolo. La somma delle quantità deve corrispondere al numero dei partecipanti e deve esserci almeno un ruolo della squadra dei lupi.
