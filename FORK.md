# Paradev++

Paradev++ è il nuovo nome di Superset++. Fork personale di
[ParadevAI/Paradev](https://github.com/ParadevAI/Paradev) (già Superset),
basato sul tag desktop **2.2.0**.
Il logo, i dati e gli aggiornamenti restano
gli stessi: per compatibilità alcuni nomi tecnici sono invariati, come descritto
in [Identità e nomi tecnici](#identità-e-nomi-tecnici). Usa i servizi ufficiali per
login e sincronizzazione; le estensioni del fork girano sull’host locale.

[Installazione](#installazione-e-compatibilità-dei-dati) ·
[Account e quote](#account-prima-dellavvio-e-quote) ·
[Continuazione automatica](#continuazione-automatica-delle-chat-claude) ·
[Trasferimenti](#trasferimenti) ·
[Protezione dei branch](#eliminazione-workspace)

## Uso quotidiano

- **Chiedi a un agente**: in qualsiasi chat puoi far usare all’agente le funzioni del
  fork a parole tue, per esempio «crea un bot che guarda ogni nuovo errore di produzione
  e mi dice quali sono urgenti» o «ogni giorno lavorativo alle 9 e alle 14 controlla i
  pacchetti da aggiornare». L’agente trova da solo la skill giusta e usa i comandi
  `paradev fork-*`: flussi e pianificazioni, bot, issue Jira, pull request, errori
  Sentry, vecchie chat, account e quote, progetti con più repository, server MCP. Crea
  subito quello che chiedi e te lo mostra; chiede prima solo se manca una scelta
  importante, se un flusso aprirebbe ticket e PR da solo o se un bot ha bisogno
  dell’accesso completo. Merge, approvazioni, login, token e cancellazione dei worktree
  restano a te, nell’app. Elenco e limiti: [docs/fork-agents.md](docs/fork-agents.md).

- **Settings → Fork Settings → Storage → Portable backup** crea un archivio completo e
  cifrato per trasferire dati locali, impostazioni, chat, profili agenti,
  repository e worktree su un altro Mac. Mostra l’anteprima e i percorsi mancanti;
  il ripristino rimappa i percorsi e conserva copie di sicurezza dei dati già
  presenti. Include file ignorati, dipendenze e credenziali locali. Gli agenti
  vengono fermati durante l’operazione. Le chat di Claude restano nella cartella con
  il nome nuovo del progetto; i collegamenti rotti lasciati dai ripristini precedenti
  alla 2.2.0, che impedivano di salvare e compattare le chat, vengono tolti da soli.
  Guida e limiti:
  [docs/fork-portable-backup.md](docs/fork-portable-backup.md).

- **Settings → Fork Settings** ha in alto un indice delle sezioni. I pulsanti
  dell'app che chiedono di collegare un account aprono direttamente **Connections**
  (`FORK_CONNECTIONS_SETTINGS`).
- **Settings → Fork Settings → Connections** configura GitHub, Bitbucket Cloud e Jira Cloud.
  Le stesse schede sono disponibili nell'onboarding. Jira e Bitbucket accettano
  token personali oppure un servizio OAuth compatibile; un broker può collegarli
  entrambi. Jira abilita la sorgente Tasks anche con le funzioni Pro nascoste.
  Le chiamate partono dall'host verso le API ufficiali, indipendentemente dal login
  Superset. Contratto OAuth e limiti: [docs/fork-integrations.md](docs/fork-integrations.md).
  GitHub e Bitbucket condividono la schermata Pull Requests, con l'icona del
  provider su ogni repository. Jira è la vista Tasks predefinita quando
  configurato: ricerca, filtri rapidi, lista/board e dettaglio affiancato;
  JQL resta disponibile nei controlli avanzati.
  La board Jira permette di spostare le card con le transizioni consentite;
  scegliendo una board e uno sprint usa le colonne configurate in Jira, anche
  quando raggruppano più stati. Il badge di stato apre le azioni in lista,
  board e dettaglio; un trascinamento con più stati possibili chiede quale usare.
  Il dettaglio mostra i workspace collegati con azioni compatte; **Link existing
  workspace** cerca per nome, progetto o branch e riconosce quelli già collegati.
  **Let agents use …** nella scheda di Jira, Bitbucket, Sentry e degli account GitHub
  con token, spento di default, permette agli agenti di questo computer di usare
  l’account collegato: issue, pull request (mai approvarle o unirle) ed errori in sola
  lettura. Usano i comandi `paradev fork-jira`, `fork-prs` e `fork-sentry`, spiegati
  dalle skill incluse: non serve un server MCP e il token resta nell’app. Dettagli:
  [Jira for agents](docs/fork-integrations.md#jira-for-agents-integration-version-15) e
  [Other services for agents](docs/fork-integrations.md#other-services-for-agents-integration-version-16).
  **Flows** nella barra laterale (anche dal pulsante in Tasks) porta un problema
  dall’analisi alla PR. Un flusso si crea con tre scelte: da dove parte (nuovo
  errore Sentry, nuova issue Jira o a mano), il progetto e quanto fa da solo.

  | Passo | Step by step | I approve the fix | Do everything |
  |---|---|---|---|
  | Ticket Jira, se manca | chiede | chiede | da solo |
  | Analisi | chiede | da solo | da solo |
  | Modifica al codice | chiede | chiede | da solo |
  | Controlli e review | da solo | da solo | da solo |
  | Pull request | chiede | da solo | da solo |
  | Merge | sempre tu | sempre tu | sempre tu |

  Ogni passo si può cambiare. **Customize** contiene agenti, istruzioni, comando
  di controllo, branch di destinazione e cartella. Ticket, push e PR li fa
  l’app, non l’agente. Avviare un flusso a mano vale come ok all’analisi.
  Se il comando di controllo fallisce, l’agente ripara il codice al massimo 3
  volte; poi un altro agente fa la review. Il flusso si ferma se l’analisi non è
  sicura, se i controlli non passano o se la review trova un problema grave.
  **Activity** mostra causa, modifica, controlli, review e rischi di ogni
  flusso: puoi approvare, chiedere modifiche, chiudere o scartare. Un flusso in
  attesa non occupa posti in coda e un ticket appartiene a un solo flusso.
  **A single run** resta l’automazione di prima: un solo avvio dell’agente su
  issue Jira, commenti alle PR, check falliti o una pianificazione. Le regole esistenti
  non cambiano; **Continue as a flow** su un’esecuzione finita usa la sua analisi
  per continuare fino alla PR.
  Una **pianificazione** può partire a più orari nello stesso giorno, oppure ogni tot
  minuti (almeno 5) o ore fra due orari o tutto il giorno; **Add other days** aggiunge
  altri giorni con orari propri. Il modulo mostra le prossime esecuzioni e avvisa se
  sono così tante che conviene un bot: senza un bot ogni esecuzione crea un workspace.
  **Folder** è la cartella della barra laterale in cui finiscono i workspace:
  una sola, di base `automation`; vuota, i workspace restano fuori dalle
  cartelle. I workspace esistenti conservano i propri tag.
  La connessione **Sentry** in Fork Settings usa un token personale in sola
  lettura e funziona anche con server propri e senza Jira. I filtri mostrano solo
  i progetti che l’account può leggere: progetto, ambiente, tipo di errore,
  livello, numero minimo di eventi, ricerche salvate o la sintassi di Sentry,
  con il conteggio degli errori trovati.
  Gli elementi già presenti all’attivazione compaiono in anteprima e si possono
  avviare a mano. Quando riattivi una regola scegli se saltare o eseguire ciò
  che è arrivato durante la pausa.
  **History** mostra le esecuzioni per regola e stato, la posizione in coda e il
  motivo dell’attesa; in **Settings** ci sono i limiti di concorrenza e gli
  stati Jira da applicare per progetto alla creazione di un workspace, al
  collegamento, all’avvio automatico, all’apertura di una PR e al merge. Di base
  collegamento e merge lasciano il ticket invariato. Il merge richiede che
  l’host abbia osservato la PR collegata ancora aperta; se Jira non risponde lo
  spostamento viene ritentato, anche con il workspace archiviato.
  Il dettaglio di un’issue registra le ore su Jira (**Log time**) senza doppi
  invii e mostra le ore di oggi.
  **Today** raccoglie agenti in attesa,
  run da controllare, review richieste e task assegnati in corso o chiusi senza
  worklog, aggiornati negli ultimi 7, 30 o 90 giorni. Il layout mette i task
  in primo piano, affianca review e automazioni quando c’è spazio e mantiene
  i filtri visibili durante lo scroll. Gli stati usano gli stessi colori di
  **Tasks** e i riquadri seguono il tema scelto. **Show Today** nelle
  impostazioni mostra o nasconde la schermata. La registrazione delle ore resta
  manuale dal task: non vengono proposte né distribuite ore automaticamente.
  Le transizioni Jira mostrano anche i campi facoltativi della schermata, con
  selezione multipla e testo esteso; gli errori riportano il campo da correggere.
  **Start in workspace**
  passa l’issue all’agente; **Fix findings** fa lo stesso con i commenti aperti
  delle PR Bitbucket. Flusso, limiti e compatibilità sono in
  [docs/fork-integrations.md](docs/fork-integrations.md).
  I cambi branch fatti da terminale aggiornano anche il workspace e il suo
  collegamento alla PR: una PR di un altro branch non resta quella corrente,
  anche quando era già mergiata.

- **Bots** nella barra laterale crea agenti con nome, volto, ruolo e memoria che
  lavorano su questo computer, con i tuoi agenti e account. Un bot ha una sola
  chat che continua nel tempo: lo svegliano un tuo messaggio, la risposta a una
  sua domanda, la fine di un lavoro delegato o un’automazione di **Flows**
  (issue Jira, errori Sentry, commenti e check delle PR, orari) quando in “Who
  takes care of it?” scegli **One of your bots**.
  Il ruolo si scrive a parole proprie; i pulsanti di esempio ne propongono tre.
  **Developer** è il profilo predefinito. Il bot legge i progetti assegnati
  e ti chiede di approvare ogni nuovo workspace prima di delegare le modifiche.
  **Read only** esclude le deleghe. **Autonomous** le avvia automaticamente.
  Puoi riservare singoli progetti alla sola lettura.
  I tre profili protetti richiedono macOS e il client ufficiale di Claude, Codex,
  Cursor o Grok. Usano gli account delle chat normali. Un account Claude va
  autorizzato una sola volta, con **Authorize** nell’editor del bot: Anthropic
  riserva l’accesso dal browser al proprio client. Dopo basta sceglierlo. Al loro
  interno l’agente legge e modifica file, ma non può avviare Git, Node, Python,
  build o test. Gli script di setup e di archiviazione del progetto non partono
  nei loro workspace. **Full access** consente all’agente di operare con i tuoi
  permessi sul computer e richiede una conferma nell’editor.
  La memoria è il file `MEMORY.md` nella cartella del bot, leggibile e
  modificabile dalla sua pagina. Oltre 120.000 token la chat continua in una
  nuova, con una nota scritta dal bot.
  I bot lavorano con Paradev++ aperto e il computer acceso. Dalla pagina
  dei bot puoi fermarne uno o tutti insieme. Consulta la
  [guida ai bot](docs/fork-bots.md) per limiti e accesso ai dati.

- **Ultracode** per Claude si attiva dal menu del modello, in una chat aperta e
  prima di crearla, e nella scelta dell’agente di automazioni, flussi e bot.
  Compare solo se il modello e l’account lo offrono; nelle chat aperte vale dal
  messaggio successivo. Nei terminali resta il comando di Claude Code.

- Le etichette del repository e del branch nel pannello laterale usano lo spazio
  disponibile: il branch non è più fermato a 192 px. Anche i branch dei worktree
  importabili, le issue collegate e i riepiloghi CI si accorciano solo quando
  non entrano nel contenitore, con il valore completo nel tooltip dove previsto.

- **Settings → Fork Settings → Agent updates** controlla una volta al giorno se ci sono
  versioni nuove dei CLI di Claude Code, Codex, Cursor Agent e Grok e lo segnala
  con un popup in basso a destra, come per gli aggiornamenti di Paradev++.
  Claude Code segue il canale di `claude update` (`autoUpdatesChannel` nel
  `settings.json` del profilo, predefinito `latest`) e lo confronta con il tag
  npm dello stesso canale; ogni canale ha la sua cache. Con il canale `stable`
  segnala anche una versione più nuova su `latest`: **Install latest** esegue
  `claude install latest` senza cambiare il canale del profilo. Per le
  installazioni npm o Homebrew di Claude mostra solo la versione. Codex usa il tag npm
  `latest`, Cursor Agent la versione nello script `https://cursor.com/install`,
  Grok `grok update --check --json` (il suo canale). Le versioni a data di
  Cursor si confrontano senza zeri iniziali. **Update**
  esegue un comando fisso e mostrato prima (`claude update`, `cursor-agent update`,
  `grok update`, oppure
  `npm install -g @openai/codex@latest` per un’installazione npm), poi rilegge
  la versione e dice se non è cambiata; **Later** nasconde per un giorno le
  versioni mostrate; una versione uscita dopo compare comunque. Non aggiorna mai da solo e l’app non indovina come
  è stato installato un CLI: per le installazioni che non riconosce (per
  esempio Homebrew) mostra solo la versione nuova. Il controllo giornaliero si
  spegne dall’interruttore nella stessa sezione; **Check now** lo forza.

- **Settings → Fork Settings → MCP servers** gestisce un solo elenco di server MCP
  (HTTP, SSE, stdio) per tutti gli agenti e gli account dell'host, salvato in
  `$SUPERSET_HOME_DIR/fork/mcp-servers.json`. Al primo avvio importa quelli di
  `~/.claude.json` senza toccarli. Le chat ACP ricevono l'elenco a ogni sessione;
  i terminali `claude` e `codex` lo ricevono dai wrapper (`--mcp-config` e `-c`).
  Header e variabili restano sull'host: l'interfaccia mostra solo i nomi.
  Ogni server attivo mostra **Online · N tools** (i nomi si espandono) oppure
  il motivo: login richiesto (401/403), server irraggiungibile, comando che
  non parte, nessuna risposta entro 10 secondi o connessione fallita. L'host si
  collega con il client MCP ufficiale come farebbe un agente (i server stdio
  partono con l'ambiente della shell degli agenti), elenca i tool e chiude; il
  risultato vale un minuto, **Check again** lo rifà e al massimo tre controlli
  girano insieme. Dice se il server risponde adesso, non lo stato della
  connessione dentro una chat già aperta: se qui è online ma la chat non vede i
  tool, riaprire la chat le ripassa i server.

- **Icona nella barra dei menu → Keep the Mac Awake** (solo macOS) impedisce lo
  stop per inattività: **While Agents Work** (predefinito) lo fa solo quando
  almeno un agente ha un turno in corso, **Always** finché l’app è aperta,
  **Never** mai. Usa `powerSaveBlocker` di Electron, come `caffeinate -i`: lo
  schermo si spegne lo stesso e il blocco termina con l’app. Lo stato degli
  agenti si legge ogni 30 secondi da `terminalAgents.list` dell’host-service,
  anche con la finestra chiusa; un turno senza eventi da 3 ore non conta più, tranne
  nelle chat integrate, che inviano eventi solo quando cambia lo stato. Se una lettura
  fallisce resta valido lo stato precedente, per al massimo 4 letture.
  La scelta è salvata in `$SUPERSET_HOME_DIR/fork/keep-awake.json`. Chiudendo il
  coperchio il Mac va comunque in stop.

- **Settings → Fork Settings → Interactive home background** attiva uno sfondo di
  caratteri nella home di creazione dei workspace, anche sotto la barra in alto,
  e nella schermata di un workspace senza schede aperte.
  A riposo onde grigie, lente e tenui nascono in punti casuali e si
  allargano; muovendo il mouse se ne generano altre lungo il percorso. Ogni
  click genera un’onda arancione dal profilo irregolare, con increspature
  secondarie; i caratteri cambiano sulla cresta. Il logo Paradev++ fa parte
  dello sfondo: caratteri fermi e tenui che diventano arancio pieno dove passa
  un’onda da click, seguendone la forma. Al massimo cinque onde da click restano
  attive insieme, con almeno 0,2 secondi fra un click e il successivo; un nuovo
  click non cancella quelle in corso. Colori e contrasto seguono il tema scelto
  in **Settings → Appearance**, chiaro, scuro o personalizzato. L’opzione è
  attiva per impostazione predefinita; chi la disattiva mantiene la scelta su
  questo dispositivo. Il disegno
  avviene in WebGL2 sulla GPU, alla risoluzione nativa dello schermo e senza
  librerie aggiuntive: 15 fotogrammi al secondo a riposo, 60 durante un’onda da
  click, nessuno quando la finestra è inattiva. Senza WebGL2 la home resta
  quella originale. Con **riduci movimento** mostra una composizione statica.
  Pulsanti, campi e menu mantengono i propri click.
- La barra a sinistra mostra il **nome** di ogni pagina sotto l’icona. Un nome troppo
  lungo si accorcia e resta intero nel suggerimento.
- **Settings → Fork Settings → Hide Pro features** nasconde anche i selettori del
  dispositivo nella home, in **Workspaces** e nelle impostazioni Git e progetto.
  In questa modalità la creazione, l’elenco dei workspace, la scheda **Archived** e
  le impostazioni usano il computer locale, anche con una selezione remota salvata
  o in un link.
- Nel composer della chat, come nella creazione di un workspace, ci sono il
  selettore del **modello** e il tondino dell’**account** con la quota.
  Il selettore mostra tutti gli agenti come schede: modello ed effort
  dell’agente in uso si applicano subito; per un altro agente restano una
  bozza finché **Switch** non sposta la chat, e chiudere il selettore la
  annulla. Il modello scelto nel selettore resta quello della chat: viene
  salvato nei dati del pannello, quindi cambiare workspace o chat e tornare non
  rimette l’agente sul suo modello predefinito (Auto per Cursor). Grok offre Grok 4.7, 4.6 e 4.5. Grok 4.7 arriva fino a xHigh
  quando il suo override locale dichiara `reasoning_efforts`; Grok 4.5 arriva
  fino a High.
  Nello stesso selettore, **Auto-compact** salva una soglia manuale per la
  configurazione dell’agente (token per Claude e Codex, percentuale per Grok,
  token di riserva per OpenCode). Il valore nativo è predefinito e si può
  ripristinare con **Reset to default**. La soglia si applica al prossimo
  avvio dell’agente. Per Claude il selettore mostra anche a quanti token parte
  la compattazione predefinita: lo chiede alla chat aperta quando è ferma e lo
  ricorda per account e modello, così compare anche nelle chat nuove. Il minimo
  è 67.000 token; una percentuale salvata con le versioni precedenti alla 2.2.0
  resta valida finché non la cambi. Per Cursor, **Context window** mostra le opzioni del
  modello, ad esempio 300k o 1M quando disponibili.
  Modelli ed effort arrivano dall’ultima lettura salvata dall’host in
  `$SUPERSET_HOME_DIR/fork/model-catalog.json`, condivisa per agente sullo stesso
  host, per tutti gli account e workspace (64 voci, 30 giorni). Il catalogo resta
  valido per 24 ore anche nel renderer: cambiare account o workspace non svuota
  la lista e non avvia una nuova lettura. Ogni catalogo ricorda la versione del CLI che lo ha prodotto:
  se il CLI viene aggiornato, dall’app o da un terminale, la lista vecchia resta
  visibile mentre l’host legge quella nuova. Il renderer ricontrolla l’host ogni
  10 minuti e subito dopo **Update**. Dopo 24 ore la lista salvata resta
  visibile mentre si aggiorna; il refresh manuale aggiorna subito, anche con
  un modello già selezionato. Ogni lettura riuscita aggiorna il file. Cambiare
  la configurazione dell’agente crea un catalogo distinto. Cambiando modello resta visibile l’effort
  attuale finché arrivano le opzioni del nuovo modello.
  Il tondino elenca gli account con la quota, la continuazione
  automatica, i reset del provider e la copia dell’ID sessione. In una chat
  Claude o Codex, scegliere un altro account sposta subito la chat su quell’account
  con tutta la cronologia; se l’agente sta lavorando chiede prima di interrompere il
  turno. Con un host che non lo supporta, per Codex si apre la conferma di cambio.
  Quando la chat si ferma per il limite, il menu account dell’avviso fa lo stesso
  e riprende il lavoro: prima i messaggi in coda, altrimenti "Continue". L’account
  predefinito non cambia. Se l’agente non parte su nessuno dei due account, i
  messaggi in coda restano nella chat e partono quando la riprendi.
  Il cambio funziona anche su una chat che non è riuscita a partire.
  Se l’account salvato di una chat Claude o Codex non è più utilizzabile
  (disconnesso, token o abbonamento scaduto) e quello predefinito sì, la chat
  riparte sull’account predefinito invece di fermarsi su "Reconnect account":
  copia la conversazione nel nuovo profilo, lo ricorda per le riaperture
  successive e lo dice nella chat. Se nemmeno il predefinito funziona resta
  l’errore. Una chat Claude aperta e chiusa senza messaggi non ha una
  conversazione da riprendere: alla riapertura riparte come nuova invece di
  dare "Resource not found".
- La conferma sceglie account, posizione (stessa chat, pannello affiancato o
  nuova scheda) e trasferimento: **Full history** riprende la conversazione
  nativa con gli strumenti, **Summary only** passa solo i messaggi. La chat di
  partenza resta aperta finché la nuova non è avviata; il cambio account
  mantiene la chat nello stesso pannello.
  Se Claude è occupato, **Stop and switch account** interrompe il turno e
  attende l'arresto del processo prima di riaprire la cronologia sull'altro
  account. I messaggi in coda restano in pausa e la scelta **Continue** non
  cambia. Se l'arresto fallisce, il trasferimento non parte.
- Le chat lunghe restano reattive. Un cambio di stato della chat (in corso, ferma,
  consumo del contesto) non ricrea più elenchi di comandi, modalità e opzioni
  quando sono uguali, quindi menu e righe della trascrizione non si ridisegnano.
  L’host conserva solo l’ultimo stato di ogni sessione nel journal: ogni stato
  sostituisce il precedente e ripete l’elenco completo dei comandi, che in una
  chat lunga occupava la maggior parte del database. Gli stati già salvati
  vengono rimossi una volta, in background, 30 secondi dopo l’apertura del
  database (`fork-session-events-pruned-v1` nella cartella dell’host). Anche delle
  chiamate agli strumenti concluse restano solo il primo e l’ultimo stato: quelli
  intermedi, che ripetono tutto l’output, vengono rimossi alla conclusione. Quelli
  già salvati si rimuovono una volta, a piccoli blocchi, 60 secondi dopo
  l’apertura (`fork-tool-calls-pruned-v1`). Lo spazio liberato viene riusato; il
  file non si riduce senza un `VACUUM`, che l’app non esegue.
- Ogni chat parte in **Full access**, anche quando riprende una sessione o
  riceve la conversazione da un altro agente o account, se non è stata scelta
  un’altra modalità. Gli agenti senza una modalità nativa di accesso completo
  usano l’approvazione automatica dell’app.
- Nel selettore dei permessi della chat compare **Plan** quando l’agente
  espone questa modalità. Usa la pianificazione nativa con **Full access**:
  approva automaticamente le richieste degli strumenti, inclusi comandi,
  tool MCP e accessi fuori dal workspace, per tutti gli agenti ACP.
  Le domande all'utente e l'approvazione finale del piano restano manuali.
  La modalità nativa resta Plan; i limiti del provider e del sistema restano validi.
- **Chat** (⌘⇧A) è l’unica azione per aprire una chat: il menu **+** usa la
  voce upstream e apre lo stesso selettore compatto della creazione workspace:
  agente, account, modello ed effort. L’account si sceglie soltanto nel menu;
  il dialog non ripete il nome del workspace. Il selettore e il menu hanno la
  stessa larghezza del pulsante **Start**, indipendente dal modello scelto.
  L’effort scelto si applica appena la nuova chat espone le sue opzioni.
  La stessa azione funziona nello workspace vuoto e dalla tastiera; le
  rimappature già salvate vengono mantenute. L’icona **Find a chat**
  nell’intestazione cerca per titolo, modello o branch nei depositi locali di
  Claude, Codex, Cursor CLI, Grok e OpenCode, nei profili e nelle cartelle del
  progetto, inclusi i worktree anche già eliminati. Se una chat è già collegata a Superset, la riapre
  e la mette a fuoco. Gli elenchi seguono l’ordine e le icone delle impostazioni.
  L’host legge ogni agente una sola volta e considera le 500 chat più recenti; se un
  account non è leggibile, il dialog lo nomina e mostra comunque gli altri.
- Gli **allegati** sono al massimo 10 per messaggio. Il limite per file dipende
  da dove li aggiungi:

  | Dove | Limite per file |
  |---|---|
  | Nuovo workspace e chat su questo computer | nessuno |
  | Campo di testo del terminale | 200 MB |
  | Nuovo workspace, chat e terminale su un altro host | 200 MB |
  | File trascinati in **Files** su un altro host | 25 MB |

  Su questo computer l’host copia il file dal disco. Negli altri casi un file
  grande parte a pezzi da 4 MB: se la rete cade viene ripetuto solo il pezzo
  perso. L’agente riceve il percorso del file, anche per un’immagine oltre i
  25 MB. Un altro host deve avere questa versione: uno più vecchio accetta file
  fino a 25 MB e l’app lo segnala.
- **CLI / CHAT**, disponibile attivando le opzioni CLI avanzate, riprende la
  stessa sessione nell’altra vista, conservando
  l’account effettivo e la configurazione. L’adattatore uscente viene fermato
  prima di avviare quello nuovo: la cronologia ha un solo processo scrittore.
- Chiudere il pannello mantiene la chat in **Background chats**. Il comando
  **Stop** ferma l’agente; se lo stop fallisce la chat resta recuperabile.
  Restano al massimo 20 chat in background per area di lavoro. Oltre il limite si
  fermano le più vecchie tra quelle inattive, mai una che lavora, si avvia o attende
  una risposta. Un avviso le segnala con **Reopen**. Una chat esce dall’elenco solo
  dopo che l’arresto è riuscito.
- La modifica di un messaggio inviato è quella ufficiale (**Edit message**, da
  Superset 1.40): Claude, Codex e pdev ripartono in modo nativo dal punto scelto,
  gli altri agenti ricevono la conversazione come testo. Le risposte dell’agente
  mantengono le azioni del fork: copia, ora, modello e diramazione **dal
  messaggio scelto**, che apre una nuova scheda con configurazione, account,
  modello e modalità. Per Grok e Cursor, **New chat from loaded messages** apre
  una chat separata dal testo caricato fino a quel messaggio. Il passaggio non
  ricostruisce lo stato degli strumenti e non ripristina i file.
- Le cartelle extra dei progetti (`project_folders`) sono tabelle del fork in
  `fork-schema.ts`, create da `ensureForkTables`: il journal delle migrazioni
  resta quello ufficiale.
- Il selettore delle cartelle con il branch (`RepoSelector`) vive nel pannello
  destro: in cima all’albero **Files** (`FileViewTree`, al posto del
  `RepoPicker` ufficiale, che non ha ancora azioni), in **Files changed**
  (`ChangesListPane`) e, se il progetto ha cartelle git, nel pannello
  **Changes** (`ForkDiffRepoBar`), dove cambia la cartella mostrata. La vecchia
  `WorkspaceSidebar` non è più montata da quando il pannello destro è attivo
  per tutti: a ogni sincronizzazione va verificato che il selettore sia ancora
  raggiungibile.
- I **piani** hanno un’anteprima Markdown nella chat e il pulsante per aprirli
  in un pannello laterale, con avanzamento dei passi. Il documento resta leggibile
  dopo l’approvazione, anche nei piani Cursor già salvati quando il testo è nella
  cronologia. La stessa vista mostra i piani strutturati degli altri agenti;
  se l’agente fornisce solo passi, mostra quelli. Anche un piano scritto come
  risposta normale si apre a lato dal pulsante accanto alla copia del messaggio. Un riferimento a file ha il
  comando per aprire il file, senza leggerlo automaticamente.
- Un nome di file scritto da solo in un messaggio (`report.docx`) che non esiste
  così com’è viene cercato nelle cartelle che lo stesso messaggio nomina prima
  (`File in /percorso/output/:`), e solo dopo per nome nel workspace
  (`ForkMessageFoldersProvider`, `mentionedFolders`, `locatePath`).
- Il contatore del **contesto** resta visibile fin dalla bozza, con dimensioni
  fisse per non spostare gli altri controlli, anche quando l’agente non comunica
  i token: in quel caso è tratteggiato e segnala il dato non disponibile. Grok
  usa la lettura nativa `session/info` all’avvio e alla fine del turno, senza
  inviare prompt per ottenere le metriche. La versione Cursor verificata non
  espone il consumo tramite ACP. Claude mantiene il dettaglio per categoria.
- I tondini di contesto e account hanno il **nome** accanto quando la barra della chat è
  larga almeno 600 px; in un pannello più stretto restano solo i tondini.
- Il tondino dell’**account** ha due anelli di consumo: esterno per le **5 ore**,
  interno per la **settimana**. Tooltip e menu indicano la corrispondenza.
  Gli anelli mostrano le due quote generali; i limiti specifici del modello
  restano nel menu e nella continuazione automatica. Una lettura resta piena
  finché gli aggiornamenti riescono, perché il consumo cambia solo usando
  l’account; una finestra oltre l’orario di reset vale 0%. L’anello diventa
  tratteggiato con dati assenti o non applicabili, con aggiornamenti falliti da
  30 minuti o con una lettura più vecchia di 6 ore; non è mai quota libera.

- **Pages** conserva il flusso ufficiale: una pagina compare dopo una pubblicazione
  riuscita. La chat usata per crearla rimane una sessione separata. Pages è un
  servizio cloud: con **Hide Pro features** attivo è nascosto e non fa richieste.
- I terminali usano **SF Mono a 12 px** su macOS, caricato dal sistema come nel
  Terminale nativo, con **JetBrains Mono** incluso come fallback. Windows e Linux
  usano JetBrains Mono a 12 px. Interlinea 1,1 e contrasto minimo 3:1 sono comuni.
  Il tema **Dark** usa la palette ANSI di VS Code, più satura di quella pastello.
  Le preferenze salvate prevalgono;
  font e valori restano modificabili in **Settings → Appearance → Terminal typography**.
  Il font variabile normale e corsivo proviene da JetBrains Mono **v2.304**
  ([sorgente](https://github.com/JetBrains/JetBrainsMono/tree/cd5227bd1f61dff3bbd6c814ceaf7ffd95e947d9/fonts/variable));
  la licenza SIL OFL 1.1 è inclusa nelle risorse dell’app.
- L’editor e i diff dei temi **Dark** e **Light** usano la palette **Dark+ / Light+**
  di VS Code. La dimensione iniziale è 12 px su ogni sistema: Menlo su
  macOS, Consolas su Windows, Droid Sans Mono su Linux con fallback
  JetBrains Mono incluso. Le legature sono disattivate; tutte le preferenze restano
  modificabili nelle impostazioni. CodeMirror mantiene il proprio parser:
  la classificazione dei token può differire dal motore di VS Code.

## Configurazione guidata di Grok e Cursor

Una nuova installazione parte con quattro agenti: Claude, Codex, Cursor Agent e
Grok. Solo questi compaiono nelle tendine e in **Settings → Terminal → Agent
settings**. Gli altri preset restano in **Add agent**, già configurati, e compaiono
negli elenchi dopo l’aggiunta. **Reset to defaults** torna agli stessi quattro. Le installazioni
esistenti mantengono i propri agenti.

In **Settings → Local agent accounts**, la scheda di Grok o Cursor mostra uno stato
compatto.
**Configure** apre installazione, login e **Apply recommended settings**;
**Advanced configuration** conserva i controlli manuali. Questa prima versione
riguarda gli agenti configurati sull’host locale nella schermata v2. Gli host
precedenti mantengono la configurazione manuale.

Il controllo riconosce il CLI dal suo help, rileva anche le cartelle di
installazione comuni e verifica ACP con il solo `initialize`, in una cartella
temporanea: nessun login automatico, sessione nuova, prompt o richiesta al modello.
Il comando generico `agent` viene considerato per Cursor solo se si identifica
come Cursor. Le verifiche hanno timeout e vengono condivise dalla cache della UI.
Il login e l’installazione si eseguono, dopo il click, nel terminale dell’app usando
il CLI e l’installer ufficiali. Il terminale resta aperto fino alla chiusura manuale.

Le impostazioni consigliate richiedono un’applicazione esplicita. Sostituiscono
comando, argomenti, trasporto del prompt e opzioni di ripresa del singolo agente;
conservano nome, icona, ordine, hook e le altre variabili. Non abilitano
l’approvazione automatica degli strumenti. Una modifica intervenuta nel frattempo
impedisce di applicare una vecchia anteprima. Le chat già aperte mantengono la
propria configurazione; comando e modello scelti arrivano ai nuovi avvii CLI e ACP.

Per Grok, **Use an API key** configura esplicitamente l’API xAI con fatturazione
separata e modello selezionato. La chiave è nascosta durante l’inserimento,
conservata nell’ambiente dell’agente sul database locale dell’host, come le
impostazioni avanzate, e rimossa dal form dopo l’invio. Le procedure del setup
restituiscono soltanto stato e conferma; i preset sincronizzati non includono
`XAI_API_KEY`. Le impostazioni del CLI che impongono credenziali o endpoint di
modello bloccano questo percorso per evitare override ambigui: restano modificabili
manualmente. Applicare le impostazioni normali o fare login non rimuove le
configurazioni API esistenti. **API key configured** indica presenza, non validità:
la verifica non usa richieste a pagamento.

Ogni persona installa il proprio CLI e collega il proprio account o chiave.
La configurazione dell’agente e la finestra di aggiunta account ricordano questo
passaggio e collegano le guide ufficiali dei CLI principali. L’onboarding distingue
il login a Superset dall’accesso locale ai repository GitHub; un account CLI già
autenticato può essere riutilizzato senza ripetere il login. GitHub resta opzionale
per progetti locali o su altri provider.
Le credenziali Git salvate vengono ricontrollate all’apertura delle connessioni e
al ritorno nell’app dopo un controllo fallito, senza riattivare account disconnessi.
Se manca `gh`, un riquadro distinto lo indica anche con l’account già riconosciuto:
con Homebrew avvia l’installazione guidata, altrimenti apre la guida ufficiale e
permette di ricontrollare dopo l’installazione manuale. Il login a Superset non
installa `gh`.
L’esportazione di preset condivisibili rimane un passaggio successivo.
Riferimenti: [Grok ACP](https://docs.x.ai/build/cli/headless-scripting),
[Grok API e priorità delle credenziali](https://docs.x.ai/build/enterprise),
[Cursor ACP](https://cursor.com/docs/cli/acp).

## Base dei confronti Git e remote Bitbucket

I contatori Git e i diff usano una base distinta per ogni branch. La scelta
salvata in `branch.<nome>.base` prevale; altrimenti l’app recupera e conserva
l’origine dal reflog quando è verificabile. Nei casi incerti mostra le sole
modifiche locali e chiede la base nel pannello Changes. Il cambio manuale
aggiorna anche contatori e liste dei commit. I remote SSH Bitbucket con
`bitbucket.org` e `ssh.bitbucket.org` identificano lo stesso repository;
restano valide le configurazioni SSH e `insteadOf` del computer.

## Account prima dell’avvio e quote

La creazione workspace propone accanto al provider l’account effettivo dell’host e
la quota disponibile per il modello scelto. La scelta vale per quella creazione;
cambiando host/provider o iniziando una nuova creazione torna il predefinito.
**Suggerito** indica l’abbonamento con più quota verificata: la scelta resta manuale.
Lo stesso riepilogo compare nel menu account, nelle intestazioni e in Usage.

### Profili indipendenti e login CLI

Aggiungi un account dal selettore della chat o da **Settings → Local agent
accounts** e accedi con il CLI del provider. Ogni nuovo profilo conserva il proprio login nella
cartella dedicata del fork. Paradev++ non copia credenziali o token dal login CLI
esterno. I profili nominati già indipendenti sono adottati nel loro percorso.

L’identità verificata del profilo resta associata a quell’account. Cambiare login
nel CLI esterno non cambia il predefinito di Paradev++. Se un profilo manca o
risulta disconnesso, rimane visibile: usa **Reconnect account** con la stessa
identità oppure scegli un altro profilo. Per una nuova identità, aggiungi un
nuovo profilo; le quote del vecchio account non vengono riutilizzate.

Il login esterno **CLI login** e il selettore **CHAT/CLI** sono nascosti per
impostazione predefinita. Per mostrarli spegni **Settings → Fork Settings →
Interface → Hide CLI options**: è una preferenza locale di questo dispositivo.
Finché l’opzione è accesa, anche i menu di creazione e cambio account nella
chat mostrano soltanto i profili separati. **CLI login** non viene mai suggerito né scelto dalla continuazione
automatica, anche quando le opzioni CLI sono visibili.

Per Claude e Codex, usare **Aggiungi account** per accedere in un profilo dedicato;
il login già presente nel terminale non è sufficiente per una nuova chat con le
opzioni avanzate disattivate. I profili, le credenziali e le sessioni già esistenti
restano conservati; il terminale di sviluppo e quelli usati per il login rimangono
disponibili. Le configurazioni che impongono credenziali API continuano a usare
quelle credenziali senza richiedere un login in abbonamento.

Gli host remoti richiedono il fork aggiornato per l’isolamento e la verifica
dell’identità. I workspace cloud non espongono i profili locali del computer.
Dettagli in [docs/fork-accounts.md](docs/fork-accounts.md).

### Account del router Paradev

Upstream può instradare Claude e Codex attraverso il router Paradev. Nel fork un
account scelto vince sempre: una chat o un terminale legato a un profilo, a un login
indicato nella configurazione dell’agente o a `SUPERSET_PINNED_ACCOUNT_ENV` usa quel
profilo e non passa dal router. Il router vale solo per gli avvii senza account
quando è impostato come predefinito dell’host. La continuazione automatica non
interviene sulle chat instradate. Gli account del router si gestiscono da
**Settings → Agents** e non compaiono negli anelli della barra del fork.

Una chat del fork ricorda il proprio account: cambiare il predefinito non la sposta,
e per questo non viene proposta tra gli agenti da riavviare.

### Letture della quota

La schermata controlla la cache condivisa all’apertura, al ritorno e ogni quindici
secondi mentre è visibile. La cache dell’host dura quindici secondi. L’host legge
la quota anche da solo, ogni minuto, e 5 secondi dopo la fine di ogni turno di
un agente (al massimo una volta al minuto); le richieste periodiche al provider
restano distanziate di cinque minuti per account e un 429 con `Retry-After` non
viene anticipato. Un errore di rete o del provider si ritenta dopo 30 secondi e
**Aggiorna** richiede sempre una nuova lettura, tranne nei 15 secondi successivi
all’ultima. I limiti per modello (per esempio Fable o Spark) valgono solo per i
modelli di quella famiglia. La scelta dell’account e la continuazione automatica usano
solo letture degli ultimi sei minuti; dati mancanti non equivalgono a quota libera.
Il rinnovo passa dal CLI del profilo, senza richieste al modello, hook o MCP:
Claude usa soltanto `/usage`, Codex soltanto le procedure RPC dell’account.
Ogni verifica ha un limite di 15 secondi, al massimo due possono essere attive e
ogni profilo viene verificato al massimo una volta ogni cinque minuti. Il backoff
`Retry-After` si conserva anche se il CLI rinnova il token. L’ultima lettura riuscita
resta sull’host per 24 ore, fino a 128 account, con la data originale e l’identità
verificata. Non viene attribuita a un nuovo login nello stesso profilo.

Cambio account e avvio sono diretti: quota vecchia, esaurita o fatturazione API
restano indicazioni nel selettore, senza dialoghi di conferma. **Ultima lettura**
mostra la quota conservata con la sua data originale. Account mancanti o
credenziali imposte incompatibili producono ancora un errore prima dell’avvio.
Cursor/Grok continuano a usare i loro crediti.
La scelta arriva a chat, CLI, avvio dopo il setup e naming. Una scelta mancante o
incompatibile con credenziali imposte produce un errore prima della creazione.
Il naming fallito deriva il titolo localmente. Le chat già aperte non vengono spostate.

## Continuazione automatica delle chat Claude e Codex

Apri il tondino dell’account nel composer → **Automatic continuation**. Le due
opzioni riguardano questa chat e sono entrambe inizialmente disattivate:

- **Passa all’account suggerito quando la quota finisce**: continua nella stessa
  chat con l’abbonamento verificato che offre più quota per il modello scelto.
- **Attendi il reset della quota e riprendi**: aspetta che la quota torni disponibile.
  Per rimanere sullo stesso account, attiva solo questa opzione. Se attivi anche
  il cambio account, può usare un altro abbonamento verificato quando disponibile.

Le spunte si salvano subito: puoi chiudere il dialogo senza premere **Continue**.
Quel pulsante appartiene alla scheda **Cambia agente o account** e applica il
cambio manuale.

Puoi attivare un’opzione anche dopo un errore di quota già ricevuto dalla chat
ancora attiva sull’host. Il fork conserva solo l’ultimo turno interrotto di quella
sessione e account; la scelta avvia la verifica e, se necessario, l’attesa.
Se la sessione è chiusa, la UI indica di premere prima **Resume**. Un nuovo prompt,
**Stop**, un cambio di modello/account o una nuova sessione impediscono di far
ripartire una vecchia attività. Non riparte autonomamente dopo un riavvio dell’host.

Il servizio host gestisce l’attesa anche quando il pannello passa nelle chat in
background. Le preferenze restano sull’host, fino a 1.024 chat per 30 giorni,
e vengono rimosse quando si elimina il workspace.

### Scelta dell’account e ripresa

La continuazione interviene dopo un errore effettivo di quota di Claude o Codex tramite ACP,
mai per una lettura vecchia o un normale errore 429. Usa abbonamenti con quota
recente verificata per il modello; esclude account API, login CLI esterno come
destinazione, duplicati dello stesso login e profili già falliti prima del reset.

Nel cambio account la conversazione nativa viene copiata conservando l’originale
e ripresa con lo stesso identificativo, modello e modalità. Viene inviata una
continuazione del lavoro interrotto, senza reinviare l’ultimo prompt. I messaggi
in coda aspettano il completamento di quel turno. Identità e abbonamento sono
ricontrollati prima della continuazione; credenziali imposte dalla configurazione
impediscono il passaggio.

L’attesa richiede una lettura riuscita successiva all’errore, controlla al reset
con un intervallo minimo di cinque minuti e rispetta `Retry-After`. Lo stato
**Waiting for quota** compare sulla chat con l’ora del prossimo controllo; **Stop**
annulla l’attesa. È limitata a otto giorni, così copre anche i limiti settimanali,
e a quattro riprese consecutive. Il solo cambio account resta limitato a 24 ore: se
la quota degli altri account non è leggibile rinnova i login scaduti e riprova fino
a tre volte, a un minuto di distanza. Quando si ferma, il menu dice perché. Tool in background attivi richiedono
intervento manuale per conservarli.

La funzione riguarda le chat Claude e Codex integrate. I terminali mantengono i controlli
nativi del CLI; gli altri agenti non cambiano account automaticamente. Se la
ripresa della conversazione fallisce per account o sessione non caricabile,
la schermata di recupero mostra un’indicazione e interrompe i tentativi automatici
ripetuti; il tentativo manuale rimane disponibile.

## Branch di partenza per progetti con più repository

**Add project → Project from existing folders** crea un progetto composto da
repository e cartelle già usati da altri progetti. Si sceglie un repository
principale e si aggiungono le altre cartelle, dall’elenco o con **Browse folders**.
Non servono un repository contenitore fittizio o un secondo clone. In **Project
Settings → Extra folders → Reuse existing folders** si possono aggiungere le
cartelle registrate anche a un progetto esistente.

I progetti composti usano un prefisso di branch distinto per progetto. Creando un
workspace **Worktree**, ciascun repository isolato riceve un checkout separato:
file e index sono indipendenti, mentre oggetti e cronologia Git restano condivisi
con il clone sorgente. Un conflitto interrompe la creazione senza aprire i file
del clone al suo posto. Per questi progetti si creano nuovi branch; l’adozione
di worktree esterni e la creazione da PR non sono disponibili. Un workspace
**Local** usa invece i file originali: le modifiche sono condivise con chi lavora
sullo stesso checkout. Le normali cartelle senza Git rimangono condivise.

Le cartelle aggiunte a un progetto valgono anche per i workspace già presenti,
ma il checkout isolato viene creato nei nuovi workspace worktree. Non vengono
convertiti o spostati automaticamente progetti o cartelle esistenti.

Le cartelle Git aggiuntive e i loro worktree riconoscono anche il formato
**reftable**: il branch corrente viene risolto tramite Git invece di mostrare
il segnaposto `.invalid` presente nel file `HEAD`. Non cambia il formato dei
repository e non duplica la cronologia. Le nuove funzioni richiedono l’host
aggiornato; su un host precedente l’interfaccia invita ad aggiornarlo.

Nella creazione di un nuovo **Worktree** di un progetto con più repository,
**Branch per repository** permette di scegliere il branch remoto per il
repository principale e per ogni cartella Git isolata. **Use the same origin
branch for all folders** applica un branch presente in tutti i repository. Le
cartelle non selezionate conservano il comportamento precedente; i checkout
originali non cambiano branch.

Prima di creare i worktree vengono recuperati i commit dei branch selezionati da
`origin`. Un branch mancante o un errore di fetch blocca la creazione, senza
ripiegare sul `HEAD` locale. Anche un branch di destinazione già esistente viene
segnalato, senza modificarlo. La selezione vale per la creazione corrente e
richiede un host aggiornato. I workspace esistenti non vengono riallineati.

## Archiviazione workspace

**Archive** toglie il workspace dalla barra laterale e conserva cartella, branch e
modifiche. Gli archivi stanno nella scheda **Archived** della pagina **Workspaces**:
**Restore** riporta il workspace, **Delete forever** lo elimina. Upstream elimina gli
archivi dopo un giorno; il fork aggiunge **Never** e lo usa come predefinito, anche per
i workspace archiviati prima dell’aggiornamento. La scelta è in **Settings → Git** e in
cima alla scheda **Archived**; con **Never** ogni riga mostra da quanto è archiviata e
non una scadenza. Un valore scelto da te (subito, 1 ora, 1, 3 o 7 giorni) resta quello
scelto. Un client senza l’opzione Never la mostra come 7 giorni, ma l’host non elimina
nulla.

Un minuto dopo l’archiviazione l’host chiude chat e terminali del workspace ed esegue
lo script di teardown del progetto; ripristinandolo viene rieseguito il setup.
Un archivio continua a possedere cartella e branch: manutenzione dei worktree,
pulizie ed eliminazione dei branch lo trattano come un workspace attivo.

## Eliminazione workspace

La preferenza globale **Elimina branch** rimane ricordata. La casella compare
soltanto dopo un’anteprima che verifica il branch; mostra il suo nome esatto.
Un workspace sulla cartella principale conserva sempre branch e file del progetto.

Sono eliminabili solo branch nuovi creati con successo dal fork: la configurazione
Git locale conserva l’ID del workspace creatore e il riferimento esatto. Le rinomine
automatiche aggiornano questa provenienza. Branch preesistenti, importati, recuperati
da remoto, condivisi o non verificabili restano conservati; nessun nome di branch
attribuisce retroattivamente una provenienza. Il backend ricontrolla prima di
eliminare e il flag `force` non aggira queste protezioni. Non elimina branch remoti.
Nelle cancellazioni multiple la preferenza si applica solo ai branch idonei.

Nei progetti con più cartelle il controllo comprende anche i worktree delle cartelle
aggiuntive. La conferma nomina quelle con modifiche non salvate in un commit, e senza
conferma l’eliminazione si ferma prima dello script di teardown. Se confermi, le
modifiche di ogni cartella aggiuntiva, file non tracciati inclusi, vengono salvate in un
commit nel suo repository sotto `refs/paradev/removed-worktrees/<id workspace>/`; un avviso
mostra il riferimento. Per recuperarle: `git branch recuperate <riferimento>`. I file
ignorati da Git non vengono salvati. Se il salvataggio fallisce, la cartella resta. Il
worktree principale segue invece il comportamento ufficiale: le modifiche confermate si perdono.

Eliminare un workspace non cancella le sue chat: la cronologia sta nello store
dell’agente, legata alla cartella in cui girava. “Find a chat” cerca anche sotto
la cartella dei worktree del progetto (`<base>/<nome progetto>`, più le forme con
suffisso e con ID usate in passato), quindi ritrova le chat di un worktree già
rimosso e le riapre nel workspace corrente come quelle di altre cartelle; per
Claude la sessione viene copiata. La conferma di eliminazione lo ricorda. La
scheda che compare sul workspace nella barra laterale dice se è **Local** (la
cartella del progetto) o un **Worktree** (cartella propria); l’icona nell’elenco
(portatile o punto) la sostituisce la PR quando c’è.

### Allegati vecchi

Immagini e file incollati restano in `.paradev/attachments` del workspace; sulla
cartella principale del progetto non spariscono neppure eliminando il workspace.
**Settings → Fork Settings → Storage** li elimina dopo N giorni (predefinito 30, `0` li
conserva), anche da `.superset/attachments`, la cartella usata prima del cambio di
nome. L’host controlla un minuto dopo l’avvio, poi ogni 24 ore, e subito quando
cambi il valore. Conta la data di modifica: un’immagine riusata in chat riparte da
zero. Le chat più vecchie mostrano come mancanti le immagini eliminate. Il valore è
per computer, in `~/.superset/fork/attachment-retention.json`. Se il file esiste ma non
è leggibile, l’host non elimina nulla.

**Delete session** nella barra laterale rimuove la cartella della sessione e i
file generati al suo interno, oltre agli allegati delle sue chat salvati
separatamente sull’host. Gli allegati usati anche in altri workspace restano
disponibili.

## Cosa è ufficiale e cosa mantiene il fork

| Funzione | Base ufficiale 2.0 | Estensione Paradev++ |
|---|---|---|
| Chat ACP e CLI/CHAT | Pannelli, protocolli, ripresa e passaggio tra viste | Account/configurazione persistenti e ponte Cursor CLI/ACP |
| Ripresa e fork dello stesso agente | Azioni ufficiali | Conservazione dei profili nelle operazioni locali |
| Modelli e opzioni della chat | Selettore ufficiale | Solo modelli dell’agente corrente; agente/account nell’intestazione |
| Cambio tra agenti diversi | Passaggio del contesto | Conversione dei formati nativi tramite txcript e provenienza locale, con conferma prima del trasferimento |
| Chat locali | Sessioni collegate all’host | Ricerca nei depositi nativi, deduplicazione per deposito e riapertura delle chat collegate |
| Account | Identità e consumi ufficiali | Profili indipendenti, login CLI separato, scelta prima dell’avvio e cambio account Claude nella chat |
| Quote e continuazione | Controlli nativi degli agenti | Riepilogo condiviso e continuazione opt-in delle chat Claude e Codex con cambio account o attesa del reset |
| Eliminazione workspace | Gestione dei workspace e worktree | Verifica della provenienza e protezione dei branch locali, importati o condivisi |
| Agenti che lavorano da soli | Devs, in cloud | Bot sull’host locale, con le automazioni del fork e la grafica dei volti di Devs |
| Skill e comandi per gli agenti | Skill `paradev:*` e comandi per workspace, automazioni cloud, pannelli e plugin | Skill `fork-*` e comandi `paradev fork-*` per ogni funzione del fork, senza login |

La chat ACP e il passaggio CLI/CHAT non sono stati introdotti dal fork.
L’integrazione riutilizza i nuovi pannelli `chat-v3` ufficiali; un piccolo
adattatore in `ForkChatExtras/utils/forkChatContext` collega le estensioni
locali ai loro dati senza mantenere una seconda implementazione del pannello.

## Trasferimenti

Il trasferimento **nativo** converte la sessione verso Claude, Codex, Cursor
CLI, Grok o OpenCode, nelle 20 direzioni supportate dal motore. Mantiene
messaggi, chiamate agli strumenti e risultati compatibili con la destinazione.
La sorgente viene conservata; ogni passaggio registra agente, configurazione,
account e sessione in un database locale. Un avviso mostra la provenienza.

Con Codex il testo del ragionamento importato resta nella cronologia come
messaggio dell'assistente. Non viene convertito in un elemento `reasoning`
OpenAI senza firma; messaggi, chiamate e risultati degli strumenti restano
disponibili anche nei trasferimenti successivi.

Quando scegli un altro agente dal menu del modello, prima del trasferimento
Paradev++ ti mostra il destinatario e ti invita a controllare l’account e la
cronologia. Il nuovo provider può ricevere dati privati della chat. Puoi scegliere
la cronologia completa o il solo riepilogo, poi confermare con **Switch**.
Se cambi agente nella stessa chat, il lavoro in background si interrompe e i
messaggi in coda passano al nuovo agente. Puoi anche aprire una chat accanto
o in una nuova scheda.

Se il trasferimento nativo non è disponibile o fallisce, il pannello resta
aperto e propone **Continua con il contesto**. Serve una scelta esplicita.
Questo trasferimento e **Solo riepilogo** leggono la sessione dall'archivio
dell'agente tramite la cronologia txcript, per tutti e cinque gli agenti.
I messaggi restano interi e sono scelti in quest'ordine: ultima richiesta,
ultima risposta, richiesta iniziale, poi dal più recente al più vecchio fino
al limite. Le chiamate agli strumenti diventano righe brevi (nome, input,
output limitato, errore); il ragionamento è escluso e le immagini sono solo
citate. Solo una richiesta o risposta più grande dell'intero limite viene
tagliata, con un segno esplicito. La selezione è adattata da T3 Code (MIT).

Il limite resta di **36.000 caratteri**; per un modello di destinazione con
finestra di contesto nota diventa un quarto della finestra, contando un carattere
come un token, fino a 160.000 caratteri. Vale la finestra che l’agente ha comunicato
per quel modello nelle chat recenti (`fork-reported-window.ts`); se manca, la tabella
in `fork-context-handoff.ts`. Con **Solo riepilogo** la chat di partenza si chiude
solo quando la nuova è avviata; se l’avvio fallisce resta aperta.
Il contesto inizia con la copertura (messaggi inclusi e omessi) e con il
comando per leggere i messaggi omessi a pagine, in sola lettura:
`superset fork-handoff history --local --workspace <id> --source <id> --before <n>`.
Il comando legge solo la sessione sorgente registrata nel database locale
delle provenienze per quel workspace. Dopo il passaggio un avviso indica
quanti messaggi sono stati inclusi.

Serve txcript con il campo `all` della cronologia (da `v0.14.4-fork.24`, la versione fissata).
Con un motore precedente, o se la lettura fallisce, il contesto torna al
diario della chat con il vecchio taglio dei messaggi più vecchi.
Il limite non si applica alla conversione nativa di txcript. La ricerca
non fonde copie indipendenti in account diversi: l’identità comprende agente,
percorso canonico del deposito e ID nativo; gli alias dello stesso deposito
vengono unificati conservando la versione più recente.

Permessi, server MCP, credenziali e ragionamento interno del modello non
vengono trasferiti. Sono supportate le sessioni di Cursor CLI, non Cursor IDE.
L’account per avvio si sceglie per Claude e Codex; il cambio di account dentro
una chat aperta è disponibile per Claude. Il cambio automatico per quota esaurita
è disponibile nelle chat Claude integrate, solo dopo aver attivato l’opzione
per quella chat: vedi [Continuazione automatica](#continuazione-automatica-delle-chat-claude).

### Verifiche delle conversioni

Il motore validato è quello fissato in `scripts/fork/txcript-version.json`. Il contesto generato da Grok,
i riepiloghi di sessione e i messaggi di ripresa automatica vengono distinti
dai prompt dell’utente. Il contesto utile resta disponibile senza attribuirlo alla persona.
I riepiloghi Claude marcati `isCompactSummary` e il contesto di compattazione
Grok mantengono il ruolo assistente nelle sei destinazioni testate. Il testo
identico incollato da una persona resta invece un messaggio utente.

I test nativi coprono tutte le 20 direzioni tra Claude Code, Codex, Cursor Agent,
Grok e OpenCode, con prompt Unicode di oltre 50 KB, esempi di tag XML, testo
di ragionamento, chiamate e risultati degli strumenti, errori dei comandi,
risultati strutturati e immagini. Le sessioni incomplete, con ID errato o fuori
dal deposito autorizzato non devono creare una chat di destinazione. Queste
prove usano archivi temporanei ed eseguono il motore fissato prima della build.

## Installazione e compatibilità dei dati

```sh
curl -fsSL https://raw.githubusercontent.com/NicolaPanero/Paradev/fork/main/scripts/fork/install.sh | sh
```

Le release includono **macOS Apple Silicon**. Su Mac chiudi l’app prima di eseguire
lo script. Per installare manualmente, scarica `Superset-fork-arm64.zip` dalle
[release del fork](https://github.com/NicolaPanero/Paradev/releases/latest).

**Windows non è ancora supportato.** La build e l’installer Windows sono sospesi:
le release non contengono più `Superset-fork-x64.exe` e i workflow non li compilano.
Il codice degli script Windows resta nel repository, non collegato alla CI, per riprendere il lavoro.

L’app Mac si chiama **Paradev++** (pacchetto `Paradev++.app`), usa l’icona con il **+** e convive con Paradev
ufficiale. Rispetto al fork precedente restano invariati bundle ID, schema `superset-fork://`,
porta locale 51742 e cartelle `~/.superset-fork` e
`~/Library/Application Support/Superset Fork`. Chat, impostazioni e login
del fork precedente continuano a usare gli stessi dati. Le vecchie build
del fork vengono rimosse dal percorso delle applicazioni; lo script locale
ne mantiene una copia in `~/.superset-fork/previous-app`.

La build include `txcript-transfer` e `txcript-cli` della stessa release.
Il nome dell’asset `Superset-fork-arm64.zip` resta stabile per compatibilità
con l’aggiornatore. La firma è ad-hoc, senza notarizzazione Apple.
Il primo passaggio da un vecchio fork installato come Superset copia una
volta i dati ufficiali senza sovrascrivere quelli esistenti; i worktree
restano dove sono. Il login può richiedere una nuova autenticazione.

Per compilare e installare dal checkout: `bun run fork:install`.
La compilazione usa i servizi di produzione e richiede che l’app precedente
sia chiusa. Per ricevere gli aggiornamenti automatici dopo una build locale,
installa una release pubblicata dal fork con lo script sopra: i dati restano
nelle stesse cartelle. Installare l’app ufficiale non aggiorna Paradev++ e
non trasferisce automaticamente i suoi dati nell’app ufficiale.

Le build pubblicate usano l’aggiornatore del fork: il primo controllo avviene
circa un minuto dopo l’avvio, poi ogni 15 minuti. Un controllo viene eseguito
anche tornando all’app o riattivando il computer, al massimo ogni 10 minuti.
Il controllo legge l’ultima release dal redirect web di `releases/latest`,
fuori dal limite di 60 richieste l’ora per IP delle API REST di GitHub, che in
un ufficio è condiviso da tutti; l’API REST serve solo a verificare checksum e
archivio della release che si sta installando.
La disponibilità di un aggiornamento compare in basso a destra, nella finestra
in primo piano, senza interrompere la chat. **Later** nasconde solo quella
release; una release successiva genera un nuovo avviso. Se l’app è in background,
l’avviso resta in attesa del ritorno alla finestra. **Check for Updates** avvia
una verifica manuale e ripropone la release rimandata nella finestra nativa.
Se GitHub limita le richieste, i controlli attendono la scadenza indicata da GitHub.
Con **Install and restart**, l’app mostra una finestra di avanzamento e resta
aperta finché download, checksum e preparazione del bundle non sono completati.
Chiudere la finestra di avanzamento annulla la preparazione. Il riavvio ha un
limite di attesa; un fallimento conserva il bundle precedente e permette di
riprovare. L’installer usa la release mostrata, non una nuova release arrivata
nel frattempo. Gli errori sono registrati in `~/Library/Logs/Superset++/fork-update.log`.
Se il trasferimento si interrompe, riprende dal file parziale con un massimo
di quattro tentativi entro 15 minuti. Anche un successivo **Install and restart**
riprende il download della stessa release. La cache conserva al massimo un
archivio, associato al checksum previsto; viene sostituito quando cambia la
release ed eliminato dopo l’installazione. Un checksum errato elimina il file
senza modificare l’app installata.

L’installazione conserva la versione sostituita accanto all’app, nascosta, come
`/Applications/.Paradev++.previous`. La nuova versione la elimina dopo 10 minuti di
funzionamento con la finestra caricata. Se la nuova versione non si avvia o si blocca,
chiudila e ripristina la precedente:

```sh
sh "/Applications/Paradev++.app/Contents/Resources/resources/fork/install.sh" --restore
```

La versione difettosa va nel Cestino. Se manca anche lo script nell’app:

```sh
curl -fsSL https://raw.githubusercontent.com/NicolaPanero/Paradev/fork/main/scripts/fork/install.sh | sh -s -- --restore
```

Il ripristino riguarda solo l’app: dati e database già migrati dalla nuova versione non
tornano indietro.

L’aggiornamento ufficiale è disabilitato nel fork.

Quando una release introduce un gruppo importante di funzionalità, al primo
avvio compare una sola volta il dialog delle novità. Riusa il renderer markdown
degli avvisi ufficiali, rimanda a questa guida e salva soltanto l’identificatore
fisso dell’ultimo gruppo visto. Gli avvisi urgenti inviati da Superset hanno la
precedenza; chiudendoli, le novità del fork restano disponibili.
Il testo è tradotto nelle 17 lingue dell’app. Ogni PR verso `fork/main` con
funzioni visibili aggiorna le novità e il loro identificatore, come indicato
in `AGENTS.md`.

Le build con il vecchio updater chiudono invece subito la finestra e scaricano
in background: attendere qualche minuto prima di riaprire o interrompere l’app.

## Branch, motore e aggiornamenti

- `main` segue senza modifiche `ParadevAI/Paradev`.
- `fork/main` integra le release stabili `desktop-v*` e le estensioni locali.
- `feature/*` conserva lo storico degli sviluppi già integrati.

Il terzo progetto è [NicolaPanero/txcript](https://github.com/NicolaPanero/txcript).
La versione validata è fissata in `scripts/fork/txcript-version.json`; nuove
release del motore non vengono adottate implicitamente. Aggiornare il file,
eseguire i controlli e solo allora creare una build. Per installare il
motore fissato localmente: `bun scripts/build-txcript-transfer.ts`.
Il menu attività del workspace elenca i task Jira collegati (`fork_external_task_links`, gli stessi
della pagina Tasks) sopra le pull request. Un clic apre il dettaglio con il cambio di stato come pannello nel pannello destro, come le pull request
(split o scheda secondo il clic, esterno apre Jira): `ForkLinkedTasksGroup`, `ForkTaskPane`, tipo di pannello
`fork-task`. Punti di aggancio in file di upstream da ricontrollare a ogni sync: una riga in
`WorkspaceActivityMenu.tsx`, la voce nel registro di `usePaneRegistry.tsx`, il tipo in `types.ts` e il caso in `getPaneKey.ts`. Issue GitHub e task Paradev non sono inclusi.
La barra del limite d'uso usa lo stesso motore di continuazione automatica del fork: il pulsante
"Resume at reset" diventa una tendina con le quattro scelte di "Automatic continuation" (`ForkUsageLimitContinue`,
hook `useForkQuotaRecovery`), salvate per chat sull'host. In `UsageLimitNotice.tsx` ci sono un import, una prop `fork`
e un ramo; in `SessionView.tsx` una riga. Il timer di upstream si usa solo se l'host non sa continuare da solo.
L'uso degli account si rilegge a intervalli adattivi: da 5 a 2 minuti per gli account oltre l'80%
(`accountQuotaProviderMs`, mai sotto i 2 minuti per non far scattare il limite del provider).
Da `v0.14.4-fork.26` il motore scrive per Cursor chat che i modelli Anthropic accettano: le chiamate
parallele di un turno in un solo messaggio (anche con un risultato scritto in mezzo), l'output dei
comandi slash come testo dell'utente e non come risultato senza chiamata, le immagini come
`{image, mimeType}`. Senza, Cursor rifiutava la cronologia ("Provider Error") o si fermava con
`Cannot read properties of undefined (reading 'toString')`.
Da `v0.14.4-fork.27` una chat Claude spostata su un altro agente mostra come messaggi tuoi solo quelli
che hai scritto. Prima ci finivano anche i testi che Claude Code scrive per il suo modello (righe
`isMeta`): istruzioni delle skill, promemoria, messaggi di altre sessioni e, con Ultracode attivo, circa
18.000 caratteri di riferimento. Ora le istruzioni di una skill restano nel risultato della sua chiamata,
i messaggi di altre sessioni e degli hook sono contesto etichettato e il resto non passa al nuovo agente.
Passano invece i messaggi scritti mentre Claude lavora: Claude Code li salva solo come allegato e prima
andavano persi. Da `v0.14.4-fork.28` una chat spostata su Claude conserva i risultati di tutti gli strumenti
chiamati insieme: prima Claude Code teneva solo l'ultimo e sostituiva gli altri con
`[Tool result missing due to internal error]`.
Zed è stato dismesso. La pubblicazione di txcript non cambia il motore usato
da Paradev++: serve aggiornare esplicitamente il pin. Il repository remoto di Zed conserva lo storico con Actions disabilitate.

`fork-sync-upstream.yml` segue quotidianamente le release stabili pubblicate.
Mantiene `main` come specchio ufficiale e propone ogni nuova release con una
pull request da `fork/sync-paradev-desktop-v…` verso `fork/main`. Non aggiorna direttamente
`fork/main` e non abilita il merge automatico. I controlli richiesti vengono
eseguiti sulla pull request; il merge resta una tua decisione.
I tag preparati prima della pubblicazione di una release non vengono proposti. `fork-release.yml` parte
su ogni push a `fork/main` (anche se contiene più commit), oppure su avvio manuale, e costruisce solo
commit non ancora pubblicati, usando il motore fissato. Un nuovo push annulla la
build precedente: resta da completare soltanto quella dell’ultima revisione.
Un minuto di attesa prima dei lavori costosi raggruppa i push ravvicinati.
Le pull request usano il workflow di regressione e salvano per 30 giorni il tree
Git verificato. Dopo il merge, la release riusa il risultato se il contenuto è
identico e l'esecuzione della PR nello stesso repository è conclusa con successo,
anche se lo SHA cambia per merge, squash o rebase. Se la prova manca, è scaduta o
il contenuto è diverso, esegue la validazione prima delle build. La prova nativa
Mac resta obbligatoria.
I controlli completi della release possono essere riusati in un nuovo tentativo
solo per il medesimo commit già validato. Download e helper fissati sono in cache;
la prova nativa Mac resta obbligatoria prima di memorizzare un pacchetto verificato.
L’opzione manuale `force` permette una ricompilazione completa.
La conclusione del sync non avvia una build: solo il merge della proposta su
`fork/main` avvia il workflow di release. Prima della pubblicazione viene verificato che il commit
sia ancora l’ultimo di `fork/main`. Il workflow controlla traduzioni,
tipi e test del fork prima di avviare la build Mac. La build
esegue le 20 conversioni native. La release viene pubblicata solo quando la build
ha superato i controlli: una build fallita lascia disponibile la release precedente.
Se il merge upstream presenta conflitti, il sync apre una pull request in bozza
che punta al commit ufficiale: va riconciliata con `fork/main` prima di completare
il merge. Una proposta già aperta o chiusa non viene ricreata al controllo successivo.
Se è fallita soltanto l’apertura della PR, il sync recupera il branch già creato
senza sovrascrivere le correzioni manuali. `FORK_SYNC_TOKEN` deve consentire
Contents, Workflows e Pull requests in scrittura.
Per sincronizzare localmente: `bun run fork:sync` su un branch di lavoro.

`fork-watch.yml` controlla ogni release conclusa e, una volta al giorno, sia l’ultima
release sia il sync. Se il runner Mac non è mai stato assegnato (job annullato senza
runner né passi), aspetta 45 minuti e riavvia quel job: circa una prova all’ora, fino a
48 in tutto, solo se il commit è ancora l’ultimo di `fork/main` e la release non è stata
pubblicata a mano. Dopo la terza prova avvisa con un commento sulla pull request unita,
dove segnala anche gli altri fallimenti; senza una PR fallisce il controllo stesso. Se il sync non
parte da più di 3 giorni lo avvia, riabilitandolo se GitHub l’ha sospeso per inattività;
non lo tocca se è stato disabilitato a mano. Il sync disabilita i workflow non presenti
nel suo elenco: `fork-watch.yml` ne fa parte.

## Riduzione dei conflitti

Il README contiene una presentazione breve del fork e conserva la documentazione
ufficiale in un blocco espandibile. Le istruzioni specifiche restano in questo
file e in `docs/fork-accounts.md`, così gli aggiornamenti delle funzionalità del
fork non richiedono di riscrivere le sezioni ufficiali.

Tenere le estensioni in file propri e limitare gli agganci nei file ufficiali:

- `fork-schema.ts` e `ensureForkTables` per i dati locali; niente modifiche
  al journal delle migrazioni ufficiali.
- Procedure additive in `agents/fork-*.ts`, `usage/fork-procedures.ts` e
  `session-transfer`; i contratti tRPC esistenti rimangono compatibili.
- `ForkChatExtras` fornisce al composer, tramite `ForkComposerControlsProvider`,
  selettore, tondino e conferma del fork; le proprietà aggiunte a `ModelPicker`
  ufficiale sono in `fork-model-picker-props.ts` e arrivano con `...fork`, lontano
  dalle righe che upstream modifica. `ForkHandoffMenus` resta per i terminali.
- Integrazioni Bitbucket e Jira: `forkHostProviders` in `app.ts` sostituisce le
  credenziali in un solo punto; i layout di PR e Tasks leggono i parametri
  `fork*` con `forkRouteSearch` (una riga ciascuno); `useForkPullRequestRedirect`
  apre i link Bitbucket; `NewProjectModal` cambia solo l’import del selettore
  e la chiamata `forkProjectCreator(...).mutate`, mentre `GitHubRepositoryPicker`
  resta quello ufficiale.
- `useForkBackgroundChats` e `ForkImportChatDialog` per gestione e ricerca
  delle conversazioni; `forkChatCloseIntent` distingue chiusura e stop.
- `fork-identity.ts`, `fork-data-migration`, `fork-updates.ts` e
  `scripts/fork/` per identità, dati e distribuzione.
- `ForkHomeBackground` (in `renderer/components`) e `fork-home-appearance.ts`
  per lo sfondo opzionale: disegno, animazione, logo e stili restano nel
  componente del fork. La home e la schermata vuota del workspace
  (`WorkspaceEmptyState`) aggiungono solo il livello di sfondo e il contenitore
  del logo; senza sfondo la schermata vuota mostra il logo `{+}` del fork.
- `useForkPaneActions` nasconde la × di un pannello quando è l’unico della sua
  scheda, perché la × della scheda fa già la stessa cosa; `page.tsx` e
  `RightPaneArea.tsx` cambiano solo il passaggio delle azioni.
- Barra delle schede e intestazioni dei pannelli senza sfondo proprio, con lo
  stesso colore del contenuto: in `TabBar.tsx` e `PaneHeader.tsx` cambia solo la
  classe del colore di sfondo.
- `ForkWordmark` per la scritta **SUPERSET++** della schermata di avvio, con lo
  stesso effetto di luce dell’originale, e della pagina di accesso.
  `AuthProvider` cambia solo l’import; il logo della pagina di accesso arriva
  dalla riga di export in `sign-in/components/SupersetLogo/index.ts`.

- Archivi: il codice del fork che legge `archivedAt` usa `tombstoned`,
  `notTombstoned` e `isTombstoned` di `archive-state.ts`. “Never” è un numero finito
  di ore (`fork-archive-retention.ts`) salvato all’avvio da `fork-archive-default.ts`
  se manca una scelta; in `archived-workspace-cleanup.ts` c’è solo l’opzione in più e in
  `archivedDeletesAt.ts` una condizione, perché un archivio senza scadenza non mostri i
  100 anni rimasti.
  La scheda **Archived** passa da `useForkWorkspacesDeviceFilter` in
  `workspaces/page.tsx`; una condizione in `useAccessibleWorkspaces.ts` esclude il cloud
  quando **Hide Pro features** è attivo.
- Router: `agent-setup/src/fork-pinned-router.ts` esclude gli account scelti nei
  wrapper; `agent-router/fork-default-route.ts` e
  `terminal-agents/fork-configured-account.ts` decidono quando un avvio è instradato.
- Allegati grandi: l’invio a pezzi è in `lib/fork-large-attachments.ts` e, sull’host,
  in `fork-attachments/fork-attachment-upload.ts`. I file ufficiali cambiano solo per
  usarlo: `forkLarge` in `sendAttachmentsToWorkspace.ts` e `createAttachmentDeps.ts`,
  `forkUploadLargeFile` nello `store.ts` del nuovo workspace e
  `forkMediaTypeForAgent` in `resolveAttachment.ts`.
- `ForkLocalAccounts` (in `renderer/components`) contiene i dialoghi di accesso;
  `UsageView/index.ts` esporta la pagina del fork e lascia intatto il file ufficiale.
- `fork-notices.ts` e `ForkProFeature` nascondono annuncio e onboarding cloud quando
  **Hide Pro features** è attivo.
- Chat lunghe: `router.ts` di `chat-runtime` legge indice e contenuti da
  `fork-chat-reader.ts`, a pagine e con una memoria limitata; `useSessionClient.ts` ha
  solo `maxURLLength` e `forkChatTransport`, che divide gli identificativi lunghi in più
  richieste, perché uno scorrimento veloce non superi la lunghezza massima di un
  indirizzo.
- Nomi nella barra a sinistra: il testo è in `ForkRailName`; `RailButton.tsx` ha una
  proprietà facoltativa `name`, che `PinnableRailButton.tsx` e `NavigationRail.tsx`
  passano, e in `NavigationRail.tsx` cambiano larghezza e distanza delle icone.
  I nomi nella barra della chat sono in `ForkComposerLabel`, usato solo da componenti
  del fork.
- Bot: tutto è in `fork-bots/` sull’host e in `ForkIntegrations/components/ForkBots`;
  l’autorizzazione degli account Claude è in `ForkClaudeBotAccess`, sotto la scelta
  dell’agente di `ForkJiraAutomationAgent`.
  Nei file ufficiali restano una o due righe ciascuno: `chatAgentBridge.ts` chiede a
  `forkIsQuietTurn` se avvisare a fine turno; `mount.ts` e `closedMidTurn.ts` lasciano
  al bot i suoi turni interrotti dalla chiusura dell’app (`forkReopenedChat.ts`);
  `project-deletion.ts` sposta le automazioni dei bot con `forkKeepBotAutomations`;
  `middleware.ts` della CLI permette i comandi `fork-*` senza login.
  `acpHarnesses.ts` avvia le chat protette con `forkBotSandbox`; `teardown.ts` e
  `setup-terminal.ts` saltano gli script dove ha scritto un agente protetto
  (`forkIsBotWorktree`); `liveSession.ts` mette nello stato della chat il segno
  `forkGuarded`, che `SessionView` passa a `ChatPaneActionsProvider` perché
  `HtmlPreviewBlock` e `WebsiteHoverCard` non carichino nulla da soli.
- Comandi e skill per gli agenti: i comandi sono in `cli/src/commands/fork-*` e
  `cli/src/lib/fork`, le skill in `plugins/paradev/skills/fork-*`. Modulo e comandi creano
  un’automazione con lo stesso codice (`fork-flow-draft.ts` e `fork-schedule.ts` in
  `shared/src`). Sull’host `session-transfer/index.ts` unisce al router ufficiale le
  procedure di `fork-agent-chats.ts`. Gli elenchi delle skill (`bundled-skills.generated.ts`
  e il README del plugin) sono generati: in caso di conflitto, `bun run generate:skills`.
- Ultracode: la scelta è in `chat/src/core/config/forkUltracode.ts`, l’applicazione in
  `chat-runtime/src/harness/acp/forkUltracode.ts`. `sessionSelections.ts`,
  `acpAdapter.ts`, `commands.ts` e gli avvii delle chat passano solo il valore.

Quando upstream assorbe una funzione, confrontare comportamento, profili e
cronologia prima di rimuovere l’estensione. Il trasferimento nativo, il ponte
Cursor e l’affinità degli account restano funzioni del fork.

## Verifiche

I test del fork coprono conversioni, annullamento del helper, isolamento dei
profili, ripresa, account, ponte Cursor, chat in background e contesto
esplicito con paginazione e troncamento. `bun run check:i18n` richiede tutte
le traduzioni delle 17 lingue. Il typecheck riguarda desktop e host-service.
Una prova manuale con gli agenti reali resta distinta da questi controlli.

Esegui `bun run test:fork` per le regressioni desktop, unità/runtime e integrazioni
host. La CI usa lo stesso comando e verifica separatamente il motore nativo
prima di impacchettare. I test usano profili simulati, database e repository
temporanei. Copertura, comandi e limiti in [docs/fork-testing.md](docs/fork-testing.md).


### Gemini e Google Antigravity

Entrambi compaiono come chat ACP quando sono presenti nelle impostazioni.
Gemini usa il CLI ufficiale (`gemini --acp`) e il login Google; il profilo
predefinito delle chat è separato dal login del terminale tramite
`GEMINI_CLI_HOME`. Un valore esplicitamente configurato resta utilizzabile.

Antigravity usa, come upstream da 2.0.16, il server ACP del CLI installato
(`agy acp`, versione 1.5.13 o successiva) con il login del CLI (`agy acp --login`).
Chat e terminale condividono lo stato del CLI. Il fork non scarica più il server
ACP di Google 1.3.0 e non tiene un profilo separato in `GEMINI_HOME`.

I test automatici verificano registrazione, identità della configurazione,
modelli Gemini, login ACP prima di apertura/ripresa e profilo Gemini separato.

Le funzionalità di account gestiti, quota, reset e continuazione automatica
non sono estese agli account Google. La continuazione automatica resta per
Claude e Codex. Il codec Antigravity di txcript riguarda il deposito del CLI `agy`,
non un deposito ACP verificato; Gemini non ha ancora un codec txcript.
Per questo i due agenti sono visibili in “Continue with”, ma la conversione
nativa verso di essi è disabilitata. Prima di abilitarla servono prove dei
depositi ACP e un account Google per validare login, entitlement e ripresa.

### Importazione dalla schermata iniziale

Accanto alla cronologia dei prompt compare “Find a chat”, con un'icona di
importazione distinta. Dopo aver scelto il progetto, apre la ricerca nel
workspace locale già esistente oppure ne registra uno sul checkout del
progetto, senza inviare prompt, avviare agenti o creare worktree. La ricerca
copre anche le sessioni negli altri worktree del progetto, compresi quelli eliminati.
“Continue with” segue tutte le configurazioni e il loro ordine nelle
impostazioni. Le configurazioni eliminate non vengono ripristinate attraverso
preset impliciti; quelle senza conversione verificata restano visibili con
la ragione dell'indisponibilità.


### Modalità chat predefinita e sessioni salvate come terminale

Con “Mostra CLI avanzate” disattivato, tutti gli agenti con un harness ACP
partono come chat, anche alla creazione di un workspace. Grok e Cursor sono
riconosciuti anche dal launcher host, oltre che dal selettore dell'interfaccia.
Una sessione rimasta in modalità terminale viene ripresa come chat usando
il suo ID nativo. Se sta rispondendo o aspettando un permesso, il passaggio
attende la fine del turno. Una shell normale resta una shell.

Un errore di conversione mostra un pulsante Retry; non provoca un nuovo agente
né tentativi automatici continui. Riattivando le opzioni CLI avanzate è ancora
possibile scegliere la modalità terminale.

Il controllo guidato Grok/Cursor negozia ACP 1 e 2, con i nomi dei campi di
entrambe le versioni, e invia solo `initialize`. Se il controllo non riesce a
confermare la chat, le impostazioni mostrano “CLI installed” e spiegano che la
compatibilità verrà verificata all'apertura. Questo esito non forza l'uso del
terminale e non implica che una chat già funzionante sia incompatibile.


### Full access nelle chat ACP

Il menu delle modalità offre Full access anche per Cursor e per gli altri
agenti ACP configurati. Quando l'agente espone un bypass nativo, viene usato
quel modo. Negli altri casi la chat approva automaticamente le richieste di
permesso degli strumenti, usando le opzioni effettivamente offerte dall'agente.
Cursor viene portato in modalità Agent, se prima era in Ask.

La scelta viene salvata insieme alla chat e alla preferenza dell'agente,
come le altre modalità. Può essere attivata anche quando un comando aspetta
Allow e può essere disattivata tornando alla modalità con conferme. Non
modifica i file globali dei permessi del CLI. Restano validi i limiti del
provider, del sandbox e del sistema operativo; le domande per chiarire il
lavoro richiedono ancora una risposta.

I test coprono ACP 1 e 2, ripresa delle sessioni, modalità native, richieste
pendenti, cambio di modalità rifiutato o confermato in ritardo, aggiornamenti
del modello/modalità e isolamento tra conversazioni. La modalità aggiunta
alla chat non viene inviata al provider come un ID nativo inventato.


### Continuazione automatica della chat corrente

Current chat è disponibile per tutti gli agenti ACP. Le due opzioni sono
separate: cambiare account quando la quota finisce, oppure aspettare il reset
e riprendere sulla stessa sessione. Quando un agente o un host non supporta
una delle opzioni, la sezione spiega il requisito mancante senza mostrare una
spunta che non potrebbe funzionare.

Claude e Codex supportano entrambe le opzioni. Possono essere abilitate anche
dopo un errore di quota, finché la stessa chat è ancora attiva; Stop, un nuovo
prompt o un cambio di modello annullano la ripresa del vecchio lavoro. Le
quote devono essere recenti e verificate, gli account alternativi isolati e
in abbonamento. Il login CLI e le chiavi API non vengono suggeriti come
alternative. Quota esaurita, autenticazione fallita e rate limit temporaneo
sono condizioni diverse: questi ultimi non attivano la rotazione.

La ripresa mantiene sessione, modello e modalità dei permessi, compreso Full
access. Per Codex viene copiata soltanto la cronologia del rollout nel profilo
di destinazione; credenziali, configurazione e database dell'account non
vengono copiati. Una cronologia di destinazione più recente o incompatibile
interrompe la rotazione e lascia disponibile la chat originale. La ripresa
usa strictResume, così un errore non genera silenziosamente una chat vuota.

Cursor, Grok, OpenCode, Gemini, Antigravity e gli altri agenti mostrano per ora
il requisito mancante. Le quote lette da altri store o provider non vengono
attribuite automaticamente alla sessione ACP attuale. Gli host precedenti
continuano a gestire Claude; Codex viene abilitato solo quando l'host espone
esplicitamente le nuove capacità.

## Identità e nomi tecnici

Su macOS l’app si chiama **Paradev++** anche nel pacchetto: `Paradev++.app`, con
l’eseguibile `Paradev++`. Non cambiano, perché i dati, il Portachiavi e gli
installer già distribuiti li cercano per nome:

| Elemento | Valore conservato |
|---|---|
| Nome interno (`app.name`) | `Superset++`: voce del Portachiavi e cartella dei log |
| Eseguibile Windows | `Superset++.exe`: l’installer Windows accetta solo questo nome |
| Bundle ID e protocollo | `com.superset.desktop.fork`, `superset-fork://` |
| Cartelle dati | `~/.superset-fork`, `~/Library/Application Support/Superset Fork` |
| Registro aggiornamenti | `~/Library/Logs/Superset++/fork-update.log` |
| Asset di release | `Superset-fork-arm64.zip` |
| Pacchetti e CLI | `@superset/*`, comando `superset` (alias `paradev`) |

`forkIdentity` separa il nome del pacchetto (`productName`) dal nome interno
(`runtimeName`, scritto in `extraMetadata.productName`).

### Da `Superset++.app` a `Paradev++.app`

L’installer della 2.0.0 e delle versioni successive riconosce `Paradev++.app`
nello zip: installa la nuova app nella stessa cartella, la rilancia e sposta
`Superset++.app` nel Cestino. Se un passaggio fallisce, la vecchia app resta al
suo posto. Una versione precedente alla 2.0.0 non può aggiornarsi dall’app:
serve lo script di installazione. Dopo l’aggiornamento l’icona nel Dock va
fissata di nuovo.

La sorgente delle release ufficiali è in `scripts/fork/upstream.json`
(`ParadevAI/Paradev`); script e workflow la leggono da lì.
