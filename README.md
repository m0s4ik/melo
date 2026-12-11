# 🍎 Il Melo Fisico

Lo stesso identico prompt — «una simulazione fisica di un melo» — dato a modelli
e configurazioni diverse, per vedere cosa cambia nel risultato.

**Le prove si guardano qui: https://m0s4ik.github.io/melo/**

Ogni prova sta in una cartella il cui nome dice come è stata generata:
data, modello, quantizzazione, configurazione del runtime.

| prova | durata | esito |
|---|---|---|
| [`2026-12-11-qwen4-35b-a3b-ud-iq4_xs-effort-high`](2026-12-11-qwen4-35b-a3b-ud-iq4_xs-effort-high/) | 1 h 49 min | albero stabile, banco di prova scritto dal modello |

## Regola

I file dentro le cartelle delle prove sono **esattamente come il modello li ha scritti**.
Non vengono corretti a mano, nemmeno quando il difetto è evidente: altrimenti il
confronto non vale più niente. L'unica pagina scritta da una persona è l'indice in root.

## Il compito

Simulazione in canvas 2D: rami elastici, mele che si staccano, animali che si posano
sui rami, vento, lanci. Nessuna dipendenza esterna.

| tasto | azione |
|---|---|
| `S` | scuoti l'albero |
| `T` | modalità lancio (trascina per mirare) |
| `W` | vento |
| `R` | ricostruisci l'albero |

Dove la prova include un banco di prova scritto dal modello, si esegue con
`node test_physics.js` dentro la cartella della prova.
