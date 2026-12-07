# Phrasebound

Phrasebound is a Chrome and Edge extension for learning languages from video. It underlines idioms, phrasal verbs, proverbs and other multiword expressions in YouTube subtitles while the video plays, in twelve languages: English, German, French, Spanish, Italian, Portuguese, Russian, Tagalog, Japanese, Korean, Mandarin and Cantonese. Each expression shows its meaning, its type, and how often it is heard in speech, using spoken-frequency norms counted in YouTube captions.

Version in this repository: 1.2.2.

## What it does

- Two subtitle lines over the video (original and translation) and a clickable line list.
- Expressions in each line are underlined. Expressions that are often meant literally get a quieter, dotted underline.
- An Idioms tab lists every expression in the video with a replay button, its meaning and a spoken-frequency verdict ("core spoken", "common", "mostly scripted", "rare").
- Saving, review drills and Anki export.
- Reading aids for Japanese and Chinese, and word lookups.

Expression lists hold 145,410 entries built only from openly licensed dictionaries (Wiktionary, JMdict, the National Institute of Korean Language dictionaries, CC-CEDICT, CC-Canto and others).

## Install from source

1. Download or clone this repository.
2. Open `chrome://extensions` (or `edge://extensions`) and switch on Developer mode.
3. Click **Load unpacked** and choose the `ext` folder.

## Privacy

Matching runs in your browser; caption text is not sent anywhere for idiom detection. Optional features that you turn on (machine translation, online dictionary tabs, example sentences) contact the services they name.

## Research

The detection, precision on real captions and ranking of Phrasebound are evaluated in a forthcoming preprint by Peter Pang. The spoken-frequency norms are described in:

Pang, P. (2026). *Listed but unspoken: Cross-linguistic spoken frequency norms for 133,302 dictionary phrases in twelve languages* [Preprint]. Zenodo. https://doi.org/10.5281/zenodo.24893396

Phrasebound builds on ideas from IdiomsTube (Lin, 2022, *ReCALL* 34(2), 185–200, https://doi.org/10.1017/S0958344021000252), in particular its template notation for formulaic expressions.

## Licence

Code: MIT (see `LICENSE`; data notes in `DATA_LICENCES.md`). Data in `ext/data/`: the licences of their sources, mostly CC BY-SA 4.0 (see `ext/data/LICENCES.md` and `ext/credits.html`).

Author: Peter Pang, Independent Researcher, Hong Kong, ORCID [0009-0006-5503-0604](https://orcid.org/0009-0006-5503-0604)
