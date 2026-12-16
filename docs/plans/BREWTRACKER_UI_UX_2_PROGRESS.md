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

## 16.12.2026 — mērījumu melnraksti

- IndexedDB atsevišķas melnrakstu atslēgas pēc darītavas, datu atiestatīšanas versijas, operatora un partijas. Servera stāvokļa ielāde nepārraksta melnrakstus.
- Atjaunošana, atgriežoties formā; notīrīšana ar apstiprinājumu; redzams saglabāšanas kļūdas stāvoklis. Atjaunošanas pieprasījums neaizstāj tikko sāktu jaunu ievadi.
- Secīga ierakstīšana un dzēšana novērš veca rakstīšanas pieprasījuma pabeigšanos pēc melnraksta notīrīšanas.
- Iesniegšanas laikā forma bloķēta pret atkārtotu klikšķi/rediģēšanu. Pēc saglabāšanas paziņojums atšķir lokālo rindu no servera.
- Trīs mērķēti testi: atslēgu izolācija, rakstīšanas/dzēšanas sacensība, atkārtota rakstīšana pēc krātuves kļūdas. Visi iziet; build iziet.
- Chrome lokālajā vidē bez Supabase izveidota skaidri nosaukta testa partija “UI pārbaude — tikai lokāli”. Pārbaudīta lauku/piezīmes atjaunošana pēc aiziešanas no formas, saglabāšana lokālā rindā un melnraksta notīrīšana pēc saglabāšanas. Produkcijas dati nav izmantoti vai mainīti.
- Ar šo partiju pārbaudīta arī iepriekšējā mērījuma atsauce un viena grafika punkta apaļā forma/nolasīšana pārlūkā.

Atlikušās saglabāšanas prasības: atomisks vairāku darbību RPC, atsevišķi darbību laiki, vecāka mērījuma piesaiste, noraidītas bezsaistes rindas ierakstu atsevišķs atkopšanas žurnāls (nedrīkst pārrakstīt jaunāku melnrakstu), apgaita. Pilnā produkcijas sinhronizācija nav pārbaudīta.
