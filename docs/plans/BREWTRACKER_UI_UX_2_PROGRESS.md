# BrewTracker Pro 2.0 — ieviešanas pierādījumi

## 16.12.2026 — pirmais saskarnes uzlabojumu komplekts

Ieviests lokāli:

- Tvertņu grupas un filtri: aktīvās, gatavās, mazgājamās, Dzidra; kartīšu/saraksta slēdzis.
- Aktīvo tvertņu prioritāte pēc šodienas/kavētajiem darbiem. Darbu skaits izmanto to pašu avotu kā paziņojumu skats.
- Lasāmāks sekundārais teksts, lielākas vadīklas, fokusējamas partiju kartītes, lauku etiķešu saites un aktīvās navigācijas marķējums.
- Dialoga ārējā baltā apmale novākta; vadīklas adaptīvi ietilpst kartītēs.
- Mērījumu tabulas mobilajā skatā pārkārtojas kartītēs, saglabājot lauku nosaukumus.
- Jaunā mērījuma formā iepriekšējais ieraksts redzams tikai kā atsauce; lauki netiek kopēti.
- SVG līnijām fiksēts biezums; novērojumu punkti ir apaļas CSS vadīklas ar peles, pieskāriena un tastatūras informācijas nolasīšanu. Atsevišķs punkts attēlojas arī bez pilnas līknes. SD robežas iekļautas ass diapazonā.

Pārbaudīts:

- `npm test`: 80/80 testi, 11/11 faili. Šie testi nepierāda visu jaunā UI vizuālo darbību.
- `npm run build`: veiksmīgs. Paliek Vite brīdinājums par lielu JS pakotni (>500 kB).
- `git diff --check`: bez kļūdām.
- Chrome vietējais serveris bez Supabase konfigurācijas, tukša lokālā datubāze: pārskatīts darbvirsmas un 360 px skats, pārbaudīts Dzidras filtrs un skaitu sakritība. Pārbaudes laikā netika mainīti produkcijas dati.

Vēl nepārbaudīts/atlikušais:

- Aizpildītas partijas un grafiku jaunā attēlojuma vizuālā pārbaude, planšetes pārbaude, dialogu pilna fokusa pārvaldība.
- Melnraksti, saglabāšanas stāvokļi, atomiska vairāku darbību saglabāšana, atsevišķs darbības laiks un esoša mērījuma piesaiste.
- Apgaita, QR, pilns darbu plāna uzlabojums, kopīgs grafiku kursors/slāņi, jaunais CO₂ pārskats, eksports un iestatījumi.
- Produkcijas migrāciju inventarizācija, publicēšana un produkcijas pārbaude.

Pilnais Goal paliek aktīvs. Neviens viss posms netiek uzskatīts par pabeigtu tikai šīs daļas dēļ. Nākamais prioritārais darbs: mērījumu melnraksti un datu saglabāšanas plūsma pirms apgaitas ieviešanas.
