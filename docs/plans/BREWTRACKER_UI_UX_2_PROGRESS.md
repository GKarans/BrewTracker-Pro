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

## 16.12.2026. · 2. posma saglabāšanas daļa

- Viena nemainīga rindas vienība un viens save_measurement_group RPC vienam mērījumam ar 0–4 procesa darbībām. Katrai savs laiks Rīgā. Tukšs darbības laiks sakrīt ar mērījuma laiku. Iepriekšējo rindas ierakstu apstrāde saglabāta.
- Pieņemšana pēc skaidra apstiprinājuma, arī vēl neieplānotam darbam. Mērījuma, darbību, darba pierādījumu un audita izmaiņas ir vienā transakcijā. Atkārtots identisks pieprasījums ar to pašu ID ir nekaitīgs. Mainītu saturu ar šo ID noraida.
- Esoša mērījuma izvēle pēc laika un vērtībām saglabā tikai jaunu darbību ar sasaisti darba ierakstā. Dzēšot mērījumu, darbības paliek. Noraidījumi atkopjami atsevišķi partijas formā. Jaunāku melnrakstu sargā arī salīdzināšana pirms dzēšanas vienā IndexedDB transakcijā.
- npm test — 88 testi 13 failos. npm run build — sekmīgs, Vite brīdinājums par 734,85 kB JS failu.
- node scripts/test-measurement-group.mjs — visas migrācijas tukšā lokālā PGlite ar sintētisku auth.uid un lietotājiem. Pārbaudīta trīs darbību transakcija ar auditu, atcelšana kļūdas gadījumā, atkārtojums, cita satura noraidīšana, versijas, neatbilstošs darbs, nederīgs DH2, laiks, spiediens, CO₂ metode, anonīms lietotājs, sesija, operators, cita konta konteksts, esošs un dzēsts mērījums, labots mērījums ar agrāku datumu.
- Lokāls Chrome 390 × 844, bloķēti ārējie pieprasījumi. Sintētiski dati, viena ievade ar vārstu un DH1, dzesēšana vēlāk pie tā paša mērījuma, rindā divi pieprasījumi, viens mērījums un trīs darbības. Simulēts noraidījums, atjaunošana tukšā formā, jaunāka melnraksta aizsardzība. Pārlūks un datubāze pārbaudīti atsevišķi.
- Izlaišanai vajadzīga 202612160018_measurement_group.sql pirms jaunā klienta. Šajā solī nav publicēšanas, push vai izmaiņu attālajā Supabase.
- Lunai vispirms pabeigt 2. posma mobilās vēstures kartītes un labojumu izvēlni, pēc tam 3. posma tvertņu prioritātes un apgaitu. Pilnais Goal paliek atvērts.

Pilnā produkcijas sinhronizācija nav pārbaudīta.

## 16.12.2026 · pilnā UI/UX Goal lokālais turpinājums

### Stāvoklis un integrācija

- Sākuma commit: `dccda404d05befc7791435271a2a5d29aec57055`; darba koks sākumā saturēja tikai PIN/sesijas UI izmaiņas. Atrasts `stash@{0}` no `9e14bac`; tā analīzes prezentācijas kods un testi bija derīgi un nemainīja fizikas aprēķinus. Integrēti tikai `chart-presentation.js`, gap/timestamp/phase marker uzlabojumi, pieejamā punkta nolasīšanas labojums un testi. Stash apzināti saglabāts kā atkopšanas kopija.
- Migrāciju direktorijā jaunākās ir `202612160018_measurement_group.sql` un `202612160019_edit_measurement.sql`; ja produkcijā to vēl nav, vispirms 018, pēc tam 019, pirms jaunā klienta izvietošanas. Šajā darbā migrācijas uz produkciju netika palaistas. 018 un 019 ir papildinošas, iepriekšējās migrācijas netika pārrakstītas; vecā klienta saderība reālā projektā vēl jāpārbauda.

### Posmu pierādījumi

- **0. posms:** pārbaudīts `git status`, pēdējie pieci commit, stash un visu migrāciju nosaukumu inventārs. Produkcijas datubāzes migrāciju statuss no lokālās vides nav nosakāms.
- **1. posms:** operatora PIN skats tagad saglabā izvēlēto profilu kļūdaina PIN atkārtojumā, parāda statusu un pieejamu 4–8 ciparu ievadi. Augšējā josla rāda operatora sesiju; maiņa/iziešana vispirms izsauc esošo sesijas atsaukšanu. Esošās autentifikācijas/RPC robežas nav mainītas.
- **2. posms:** iepriekšējā mērījuma lauku atsauce un komata/punkta ievade paliek spēkā. Labojuma 019 audit/versijas scenāriji pārbaudīti ar `node scripts/test-measurement-group.mjs` PGlite vidē. Chrome scenārijā kļūdains pH tiek noraidīts ar saprotamu `4.7` ieteikumu, neveicot saglabāšanas RPC.
- **3. posms:** aktīvo tvertņu prioritāte paliek darba termiņš un stabils tvertnes numurs. Apgaitā var izvēlēties aktīvās tvertnes, atzīmēt apmeklētu/izlaistu, pabeigt un redzēt kopsavilkumu. Progresu glabā lokālais pārlūks pēc darītavas/operatora un tas pārdzīvo pārlādi; tas nav starpierīču sinhronizēts.
- **4. posms:** esošie darbu/paziņojumu statusi nav mainīti. Chrome scenārijā pārbaudīta Darbu skata atvēršana; darbu pāreju un nedēļas nogales domēna pārbaudes paliek `work-items`/`push-tasks` vienību testos. Šajā E2E netika simulēta Push piegāde.
- **5. posms:** pievienota faktisko novērojumu līniju sadalīšana pie iztrūkstošām dienām, skaidras dienu atzīmes, faktisko darbību fāžu orientieri un Rīgas laika punkta norādes. `null` novērojuma vērtība netiek zīmēta kā nulle. CO₂/formulu datnes nav mainītas.
- **6. posms:** esošais CO₂ bloks un fizikas aprēķini nav mainīti. E2E atver analīzes/CO₂ navigācijas ceļu; drošības/formulu vienību testi paliek spēkā. Padomdevēja fizikālie rezultāti šajā darbā netika pārkalibrēti.
- **7. posms:** vēstures skats ieguva alus/partijas/tvertnes meklēšanu un alus/datuma filtrus; trūkstošs vārīšanas datums netiek izdomāts. Pievienota [lietotāja pamācība](../BREWTRACKER_USER_GUIDE.md) un atjaunināts AI handover ar migrācijām 018–019 un lokālās/produkcijas robežu. Esošais PDF jau rādīja tikai CF bruto litrus; PDF drukas izkārtojums konkrētā ierīcē netika pārbaudīts.

### Pārbaudes

- `npm run test:e2e`: iziets Chrome 390×844 un 1365×900; pārbaudīts PIN neveiksmīgs mēģinājums/atkārtojums, operatora maiņa ar revoke RPC, iziešana no kopīgā konta, tīras/netīras tvertnes, netīras tvertnes neizvēlēšanās partijai, apgaitas izvēle/izlaišana/pārlāde/kopsavilkums, pH 47 brīdinājums, analīzes, vēstures un diagrammas pieejamības pamats. Visi API pieprasījumi ir sintētiski un pārtverti lokāli.
- `npm test`: 121/121 testi, 23 faili.
- `node scripts/test-measurement-group.mjs`: “Atomic group regression passed”; lokāla PGlite datubāze, 018–019 un sintētiski lietotāji, produkcijas dati nav izmantoti.
- `npm run build`: izdevās; sākuma JavaScript chunk ir 397,71 kB, nav `>500 kB` brīdinājuma.

### Vēl jāpārbauda ārpus lokālās vides

- GitHub push/netlify deploy vēl jāfiksē atsevišķi pēc commit. Supabase SQL Editor produkcijā jāpārbauda, vai 018 un 019 jau ir, un trūkstošās jāpalaiž secībā.
- Reālā operatora PIN, saglabāts mērījums/pārlāde un faktiskā operatora audita rinda jāapstiprina staging/produkcijā bez sintētisku mērījumu ievades lietotāja partijās.
- PWA, 07:00 `Europe/Riga` Web Push, Netlify grafiks un reāla iPhone/Android instalācija šajā lokālajā testā nav pierādīti.
- Pilna PDF drukas pārbaude uz konkrētās ierīces un pārlūka paliek ārpus Chrome E2E.

## 16.12.2026 · UI/UX 2.0 Goal turpinājuma papildinājums

- Tvertņu kartītēm pievienota QR saites darbība. QR modulis ielādējas tikai pēc lietotāja pieprasījuma; saite atver tvertnes vai aktīvās partijas skatu pēc parastās autentifikācijas un operatora PIN. URL parametrs pēc veiksmīgas maršrutēšanas tiek notīrīts. QR nesniedz publisku piekļuvi datiem.
- Analīzē lietotājs var izvēlēties līdz divām reāli pabeigtām tā paša alus partijām kā papildu līknes. Vidējā līkne paliek no pabeigtajām partijām; aktīvā partija un izvēlētās vēsturiskās partijas ir atsevišķas. Nepietiekamu/trūkstošu mērījumu vērtības netiek aizstātas. Diagrammu ar skārienu var vilkt uz tuvāko faktisko datu punktu, lai izlasītu tā kontekstu.
- Iestatījumos pievienots audita žurnāls CO₂ mērīšanas ierīces kalibrācijai. Migrācija `202612160020_co2_calibration_log.sql` ir papildinoša, pēc 018 un 019; RPC pārbauda operatora sesiju un pieraksta audit_log. Vecie klienti šo RPC neizmanto; migrācija vēl nav palaista produkcijā.
- Partijas skatā ir vienas partijas CSV eksports ar faktisko mērījuma laiku, procesa darbības laiku, ieraksta izveides laiku un operatoru. Nezināmi lauki paliek tukši.
- Iestatījumos pieejams paaugstināts kontrasts, lielāks teksts un 5/15/30 min neaktivitātes bloķēšana. Preferences ir tikai lokālajā pārlūkā; bloķēšana vispirms saglabā mērījuma melnrakstu un pēc tam atgriež uz PIN skatu.
- Paplašinātajā Chrome E2E scenārijā sintētiski pārbaudīts CSV lejupielādes nosaukums, QR attēls/deep link, divas vēsturiskās līknes, skāriena punkta nolasīšana, kalibrācijas RPC/audit-log atjaunošana un iestatījumu saglabāšana 390×844 un 1365×900.
- `node scripts/test-measurement-group.mjs` lokālā PGlite vidē iziet ar 018–020 un sintētiskiem kontiem. Arī 020 nav izpildīta produkcijā.
- Produkcijas Supabase migrāciju stāvoklis, Netlify publicēšana, reāla PIN/mērījuma saglabāšana, PWA un 07:00 `Europe/Riga` Push piegāde nav pārbaudīta. OpEx RLS divu darītavu, rezerves kopijas atjaunošanas, 8 t cikla un operatoru pilota pierādījumi paliek ārējie izlaišanas kontrolpunkti.
- Galīgā lokālā pārbaude: `npm run test:e2e` iziets 390×844 un 1365×900; `npm test` iziets ar 123 testiem 24 failos; `npm run build` iziets ar 408,89 kB sākuma JS chunk un bez `>500 kB` brīdinājuma; `node scripts/test-measurement-group.mjs` izvada “Atomic group regression passed” PGlite migrācijām 018–020.

## 16.12.2026 · analīzes laika ass un PDF drukas pārklājums

- `src/chart-presentation.js` pievienots Rīgas laika zonā aprēķināts `fermentationChartDay` tikai diagrammas X pozīcijai. `src/analytics.js` saglabā esošo veselo `day` analītikai, pievienojot atsevišķu `chartDay`; vēsturiskie tukšumi un vidējo aprēķini netiek mainīti. `src/main.js` un `src/batch-report.js` izmanto daļējo pozīciju, lai vienas dienas vairāki mērījumi un darbības nepārklātos.
- Sintētiskajā Chrome E2E katram skatam ir divi viena vēsturiskā vārījuma nolasījumi tajā pašā dienā; pārbaudīts, ka tiem ir dažādas diagrammas pozīcijas 390×844 un 1365×900.
- Partijas PDF HTML drukas stilā tabulu galvenes atkārtojas lapu pārtraukumos, bet tabulu rindas un diagrammas pēc iespējas netiek dalītas. Pievienots `tests/batch-report.test.js`, kas pārbauda A4, drukas galvenes/rindu stilus un tikai CF bruto caurplūdes lauku. Šis ir HTML ģenerēšanas tests, nevis konkrēta printera/PDF attēlojuma pierādījums.
- `npm run test:e2e` iziets Chrome 390×844 un 1365×900; `npm test` iziets 125/125 testos 25 failos; `npm run build` iziets ar 407,52 kB sākuma JS chunk un bez `>500 kB` brīdinājuma; `node scripts/test-measurement-group.mjs` izvada “Atomic group regression passed”. Pilnā ķēde palaista pēc koda un drukas testa izmaiņām.
- Joprojām nav staging projekta Supabase 018–020 pārbaudei, tāpēc produkcijas jaunā koda deploy nav droši izpildāms; produkcija nepārbaudīta. Aizsargāts Netlify auto-publish ir vecākā commitā. 7/8 operacionālās izcilības ārējās pārbaudes (divu darītavu RLS, backup restore citā Supabase projektā, reāla ierīce/PWA/07:00 Push un 8 t/operatoru pilots) nav lokāli pierādāmas.

## 16.12.2026 · lietotāja UI precizējumi pēc 5aaa77c

- Mērījumu vēsture paliek vienas rindas tabula katram mērījumam, nevis kartītes. Mobilajā tabulu ritina horizontāli; Labot un Dzēst ir 44×44 px, un pēdējās rindas pogas ir paceļamas virs fiksētās navigācijas.
- Labošanas dialoga X, “Atcelt”, Escape un ārpus dialoga klikšķis aizver formu arī tad, ja obligātie dati nav aizpildīti. E2E to pārbauda ar reāliem pārlūka klikšķiem 390×844 un 1365×900.
- Grafiku X ass marķējumi sakrīt ar faktiskā SVG laukuma robežām; ir pārbaudīta ģeometrija un Rīgas laika stundas pozīcijas. Trūkstošos mērījumus aizvien izlaiž, nevis interpolē. `src/analytics.js` un CO₂ līdzsvara/dzesēšanas fizika šajā izmaiņā nav mainīta.
- Jaunā mērījuma metode un labojuma forma fiksē `Taprite 2701-BCT`; vecos vērtību ierakstus un tajos saglabātās metodes nepārraksta. CO₂ ieteikuma teksts tagad to nosauc.
- No ieteikuma, darbu skaita, darbu skata un Web Push uzdevumiem izņemta automātiskā “Filtrē nākamo daļu uz Dzidru” prasība. Filtrēšanas/pildīšanas darbība paliek partijas/tvertnes skatā, kur operators to sāk pēc faktiskās vajadzības.
- Ceturtdien/piektdien darbu plānā pievienots brīdinājums par vēstures prognozēm, kas iekrīt sestdienā/svētdienā; tas ir atgādinājums, nevis automātisks termiņa pārcēlums vai tehnoloģiska komanda.
- Partijas PDF vadības kopsavilkumā aizstāts prognozētais FG sasniegšanas laiks ar ievadīto FG mērķi. Vēstures skatā nav atsevišķa zudumu bloka; tajā paliek faktiskais pildītais daudzums, ja tas zināms.
- Tvertnes/partijas virsraksta darbības telefonā paliek vienā horizontālā rindā virs mērījuma formas. Izmaiņas iekļautas lietotāja pamācībā un AI handover dokumentā; plānā fiksēta lietotāja izvēle par tabulu.

## 17.12.2026 · analīzes līkņu un procesa atzīmju precizējums

- Analīzes diagrammā paliek viena izceltā līkne izvēlētajai pašreizējai (vai pēdējai pabeigtajai) partijai un atsevišķa iepriekšējo pabeigto partiju vidējā. Atsevišķas vēsturisko partiju līknes vairs netiek uzliktas virsū; faktiskie punkti savienoti tikai savas partijas ietvaros, bet dienu iztrūkumi pārtrauc līniju.
- Blīvuma un pH diagrammās pievienota pašreizējās partijas pēdējā mērījuma dienas vertikāle, vēstures pēdējo mērījumu vidējās dienas marķieris (ja to rāda vismaz divas partijas), faktiskās vārsta/DH1/DH2/dzesēšanas darbību vertikāles un vidējais darbības laiks no reāli reģistrētām vēsturiskām darbībām.
- Spiediena diagrammā sarkanā punktotā līnija izmanto esošo CO₂ līdzsvara funkciju kā 2,26 vol atsauci pie augstākās derīgās izmērītās temperatūras pirms reģistrētās dzesēšanas; tekstā atsevišķi uzrāda 2,4 vol auksto 0,5 °C atsauci. Šī ir tikai teorētiska līdzsvara līnija, nevis spundes iestatījums vai procesa komanda. CO₂ diagrammā sarkanā līnija rāda partijas mērķi, un faktiski mērījumu punkti virs mērķa ir izcelti sarkanā krāsā.
- Papildināti vienību testi laika marķieriem, reālo procesa darbību vidējam laikam un siltās temperatūras atsaucei; Chrome E2E sintētiski pārbauda divus skatus, vienu aktīvās partijas līkni, vēsturisko vidējo, sarkanās atsauces un fāžu/dienu marķierus.
- Pārbaudes pēc šīm izmaiņām: `npm run test:e2e` iziets Chrome 390×844 un 1365×900; `npm test` iziets ar 128 testiem 25 failos; `npm run build` iziets ar 408,18 kB sākuma JS chunk un bez `>500 kB` brīdinājuma. CO₂ līdzsvara formula un dzesēšanas masas bilances modelis nav mainīti.
- Verifikācija pēc šīm izmaiņām: E2E izgāja abos skatā (sintētiskie API dati); `npm test` 126/126, 25 faili; `npm run build` izdevās ar 407,01 kB sākuma JS, bez `>500 kB` brīdinājuma; PGlite migrāciju regresija `Atomic group regression passed`.
- Produkcijas DB stāvokli un Netlify deploy šajā darba gājienā nepārbaudīja. Migrācijas 018 → 019 → 020 ir jauni lokālie faili; palaist tikai tās, kuru trūkumu Supabase vidē ir apstiprinājis administrators. Atsevišķs Supabase testa projekts nav prasība ikdienas kontam, bet bez tā nav pierādīta RLS izolācija vai ārējas rezerves kopijas atjaunošana.
