# MIDI to Score

Drop a MIDI file in the browser and read it as sheet music. Nothing is uploaded: the file is read and rendered locally.

- Reads the MIDI with [@tonejs/midi](https://github.com/Tonejs/Midi), converts it to ABC notation (`convert.js`), and draws and plays it with [abcjs](https://www.abcjs.net/).
- Finds the beat grid even when the file's ticks do not follow its PPQ, guesses the time signature, pickup and key when the file has none, and lets you override them.
- Puts piano hands (two tracks, or one wide track) on a grand staff, each hand in its own colour.
- Turns fast ornaments into grace notes and mordents.
- Layout settings: bars per line, bar width (note spacing), zoom, staff and system spacing, bar numbers.
- Playback with a cursor, print to PDF, ABC download.

`index.html?src=path/to/file.mid` loads a MIDI file from the same site.

## Run locally

It is a static site, no build:

```sh
python3 -m http.server 8765
# open http://localhost:8765
```

## Deploy

Vercel: import the repository, framework preset "Other", no build command, output directory `.` (the root).
