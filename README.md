# 🍎 Il Melo Fisico

Simulazione fisica di un melo in canvas 2D: rami elastici, mele che si staccano,
animali che si posano sui rami, vento e lanci.

Nessuna dipendenza: HTML, CSS e quattro file JavaScript. Apri `index.html` e basta.

## Comandi

| tasto | azione |
|---|---|
| `S` | scuoti l'albero |
| `T` | modalità lancio (trascina per mirare) |
| `W` | vento |
| `R` | ricostruisci l'albero |

Si possono anche trascinare i rami con il mouse e aggiungere uccello, scoiattolo o gatto.

## Com'è nato

Scritto interamente da **Qwen4-35B-A3B** (quantizzazione Unsloth Dynamic UD-IQ4_XS)
girato in locale su Strata, come banco di prova per misurare le capacità del modello
su un compito lungo e agentico. `test_physics.js` è il banco di prova che il modello
si è scritto da solo per trovare i propri bug: `node test_physics.js`.
