# BrewTracker Pro — pilna sistēmas specifikācija citam AI

Šis dokuments ir paredzēts AI vai jaunam izstrādātājam, kuram jāsaprot BrewTracker Pro bez iepriekšējas sarakstes. Tas apraksta **esošo, repozitorijā implementēto sistēmu**, nevis vēlamo nākotnes versiju. Ja dokumentā ir norādīts “nav verificēts produkcijā”, to nedrīkst pasniegt kā pabeigtu vai droši funkcionējošu produkcijas faktu.

## 1. Sistēmas mērķis

BrewTracker Pro ir mobilajām ierīcēm piemērota alus darītavas procesa lietotne. Tā palīdz vadīt fermentāciju no partijas izveides līdz filtrēšanai, pildīšanai, tvertnes mazgāšanai, vēsturei un analīzei.

Sistēmas pamatprincipi:

1. Operators ievada reālus mērījumus, nevis “ideālas” vērtības.
2. Trūkstoši vēsturiskie dati paliek tukši. Analītika tos neizdomā un neaizpilda ar nullēm.
3. Tiek nošķirts **mērījums**, **procesa darbība** un **plānotais darbs**.
4. Darbību var pieņemt viens operators un pabeigt cits; ir auditējams statuss.
5. Spiediens un temperatūra dod tikai CO₂ līdzsvara novērtējumu. Izšķīdušā CO₂ faktiskais apstiprinājums ir mērījums ar darītavas izmantoto Taprite 2701-BCT.
6. Lietotne nereglē tvertni un nedrīkst apgalvot, ka tā automātiski nosaka drošu vārsta iestatījumu.

Saskarne ir latviešu valodā. Klienta kods ir Vanilla JavaScript ar Vite, datubāze un autorizētie rakstīšanas RPC ir Supabase/Postgres, izvietošana paredzēta Netlify.

## 2. Repo un palaide

| Daļa | Vieta | Nozīme |
| --- | --- | --- |
| Lietotnes sākumpunkts | `src/main.js` | Maršruti, ekrāni, formas, notikumi, lokālais darba stāvoklis |
| Procesa noteikumi | `src/domain.js` | Tvertņu saraksts, validācija, uzdevumu prognozes, zudumi |
| Analītika | `src/analytics.js` | Līknes, vidējie, CO₂ līdzsvara un dzesēšanas modelis |
| Sinhronizācija | `src/sync.js` | Supabase datu ielāde un operatora RPC rakstīšana |
| Lokālā krātuve | `src/store.js` | IndexedDB stāvoklis un neizsūtīto izmaiņu rinda |
| BeerSmith imports | `src/beersmith-import.js` | JSON, XML un `.bsmx` parsēšana |
| PDF atskaite | `src/batch-report.js` | Drukāšanai piemērota HTML atskaite, ko pārlūks saglabā kā PDF |
| Datubāzes migrācijas | `supabase/migrations/` | Kumulatīvas Supabase SQL izmaiņas |
| Netlify funkcijas | `netlify/functions/` | Push konfigurācija un plānotais push sūtītājs |
| Testi | `tests/` | Vitest vienību testi domēnam, analītikai, importam un sinhronizācijai |

Lokāli:

```bash
npm install
npm run dev
npm test
npm run build
```

Netlify būvē ar `npm run build`, publicē `dist`. Pārlūka kodā drīkst būt tikai Supabase publicējamā atslēga. Service role atslēga drīkst atrasties tikai Netlify servera vides mainīgajos.

## 3. Fiziskā darītavas konfigurācija

Fermentācijas tvertnes ir definētas `FERMENTERS` konstantē.

| Tvertnes | Tips | Nominālā ietilpība |
| --- | --- | --- |
| 1–9 | Fermentācijas tvertne | 4 t |
| 10 | Fermentācijas tvertne | 1 t |
| 11–12 | Fermentācijas tvertne | 8 t |
| 13 | Dzidra jeb brite tvertne | Procesa tvertne filtrācijai un pildīšanai |

Darba pieņēmumi zudumu analīzei:

- pēc katra 2 t vārījuma vārkatlā paliek aptuveni 150 l;
- pēc filtrācijas fermentācijas tvertnē ar raugu aplēsti paliek aptuveni 200 l 4 t tvertnē un 350 l 8 t tvertnē;
- centrifūgas skaitītājs ir bruto plūsma: tas ietver arī discharge/tīrīšanas šķidrumu, tādēļ tas **nav** Dzidrā saņemtā alus daudzums;
- lietotnes kopējā operacionālā spiediena robeža ir 2 bar, bet tas neaizstāj konkrētās tvertnes sertifikātu, PRV vai spundes ražotāja limitu.

## 4. Datu modelis

### 4.1 Galvenās tabulas

| Tabula | Kam tā paredzēta |
| --- | --- |
| `breweries` | Darītava. Pašlaik paredzēta viena darītava, bet schema atbalsta vairākas. |
| `operators` | Operatoru vārdi, PIN atvasinājums un aktīvais statuss. |
| `operator_sessions` | Īslaicīgas, serverī validētas operatora sesijas pēc PIN ievades. |
| `fermenters` | Tvertņu numuri, ietilpība, statuss un mazgāšanas vēsture. |
| `beer_types` | Alus profili un noklusējuma procesa sliekšņi. |
| `batches` | Konkrēta vārījuma/fermentācijas partija. |
| `measurements` | Datēti blīvuma, pH, temperatūras, spiediena un CO₂ novērojumi. |
| `process_actions` | Vārsts, Dry Hop 1, Dry Hop 2, dzesēšana un pabeigšana. |
| `work_items` | Ģenerēti vai manuāli darbi ar statusu un termiņu. |
| `work_item_events` | Darbu pieņemšanas, atlikšanas, izlaišanas un pabeigšanas audits. |
| `packaging_runs` | Filtrēšanas un pildīšanas cikli. |
| `vessel_cleaning_cycles` | Mazgāšanas cikli un S/A/D ķīmijas. |
| `push_subscriptions` | Pārlūka Web Push abonementi. |
| `audit_log` | Izmaiņu žurnāls kritiskām operacionālām tabulām. |
| `backup_exports`, `backup_restore_drills` | JSON/CSV eksporta un atjaunošanas pārbaudes metadati. |

### 4.2 Partija

`batches` glabā gan konkrētās partijas fiksētus datus, gan receptes procesa sliekšņu kopiju. Tas ir svarīgi: ja nākotnē izmaina alus profilu, vecajai partijai nedrīkst pārrakstīt tās sākotnējo recepti.

Galvenie lauki:

- `batch_number`, `brew_year`, `sequence_number` — partijas identitāte;
- `beer_type_id`, `fermenter_id`, `volume_tons`, `brew_date`;
- `og_target`, `fg_target`;
- `spund_gravity`, `dry_hop_gravity`, `dry_hop_2_gravity`, `cooling_gravity`;
- `has_dry_hop`, `co2_target`;
- `status`: `active`, `dry_hop`, `cooling`, `finished`;
- soft-delete un versijas lauki auditam/sinhronizācijai.

### 4.3 Mērījums

Mērījums glabā:

- faktisko `measured_at`, nevis ievades laiku;
- `gravity`, `ph`, `temperature_c`, `pressure_bar`;
- izvēles `co2_vol` un `co2_measurement_method`;
- piezīmi, operatoru, anomāliju brīdinājumus un apstiprinājumu;
- izvēles saiti uz vienu primāro `process_action_id`.

Mērījuma datums var būt pagātnē. Tas ir paredzēts situācijai, kad operators vēlāk ievada no pierakstiem vai labo kļūdu. Anomāliju modulis var brīdināt par atpakaļdatētu mērījumu, bet to neaizliedz.

Aktīvā partijā mērījumu var soft-delete. Tas noņem mērījumu no līknēm un analīzes. Ja mērījums bija sasaistīts ar darbību, darbība paliek auditā; jaunais izlabotais mērījums tiek ievadīts ar pareizo sākotnējo datumu/laiku. Šim uzvedības režīmam produkcijā ir jābūt izpildītai migrācijai `202612150017_correct_linked_active_measurements.sql`.

### 4.4 Procesa darbība

Atbalstītie tipi:

- `spund` — aizgriezts vai iestatīts spundes/vārsta posms;
- `dry_hop` — pirmais Dry Hop;
- `dry_hop_2` — otrais Dry Hop;
- `cool` — sākta dzesēšana uz 0 °C;
- `finish` — partija procesuāli pabeigta filtrēšanas/pildīšanas gaitā.

Darbībai ir savs laiks, mērījuma konteksts, operators un piezīme. Vienā mērījuma formā var atzīmēt vairākas darbības. Tā ir domāta šādai darba secībai: no rīta paņem vienu reālu mērījumu, pēc tā paša mērījuma aizgriež vārstu, pievieno Dry Hop un/vai sāk dzesēšanu. Nav vēlreiz jāpārraksta tie paši skaitļi.

Tehniska nianse: datubāzes `measurements.process_action_id` var atsaukties tikai uz vienu primāro darbību. Pārējās tajā pašā formā atzīmētās darbības glabājas kā atsevišķi `process_actions`, ar identisku laiku un kontekstu. Tas ir apzināti — viens mērījums nav jādublē tikai attēlošanas dēļ.

## 5. Partijas numurs

Formāts ir:

```text
YY + gada kārtas numurs + tvertnes numurs
```

Piemēri:

- `0790 26918 Ješka 4t` vēsturiskais pieraksta formāts nozīmē 2026. gada 91. partiju, tvertni 8, Ješku, 4 t;
- 2027. gada pirmā partija tvertnē 12 sākas ar `27012`.

Kārtas numurs ir atsevišķs ievades lauks, var būt līdz 999 un tiek rādīts pirms saglabāšanas. Vēsturiskām partijām tas var būt ievadīts atpakaļejoši.

## 6. Operatora plūsma

1. Lietotājs pieslēdzas kopīgajam Supabase kontam.
2. Izvēlas operatoru un ievada PIN.
3. Serveris izveido/validē operatora sesiju; pārlūks glabā tikai sesijas tokenu `sessionStorage`.
4. Visi operacionālie rakstījumi iet caur operatora sesiju validējošiem Supabase RPC.
5. Pie katra ieraksta tiek saglabāts operators un, kur iespējams, audita notikums.

PIN nav paredzēts kā pilna vairāku faktoru drošības sistēma. Tā loma ir zināt, kurš operators veica darbību.

## 7. Jaunas partijas izveide

Jaunas partijas forma prasa:

1. alus nosaukumu;
2. uzvārīto tilpumu tonnās;
3. faktisko vārīšanas datumu;
4. kārtas numuru gadā;
5. brīvu un tīru fermentācijas tvertni;
6. OG, FG, vārsta slieksni un dzesēšanas slieksni;
7. Dry Hop 1/2 izvēli un to blīvuma sliekšņus, ja attiecas;
8. pildīšanas dienas CO₂ mērķi vol vienībās.

Ja izvēlas jau esošu alus nosaukumu, lietotne izmanto tā saglabātos profila sliekšņus. Ja nosaukums ir jauns, tiek izveidots jauns alus profils. Partijas tvertne pirms izveides ir jābūt `brīva · gatava`.

Vārot 4 t no diviem 2 t vārījumiem, tā joprojām ir viena fermentācijas partija ar kopējo tilpumu 4 t. Vārījumu detaļas var glabāt vēsturiskajos pierakstos/BeerSmith importā, bet fermentācijas līkne ir viena tvertnes partija.

## 8. Tvertņu stāvokļi un mazgāšana

Tvertne nevar vienlaikus būt gatava jaunai partijai un aizņemta. Praktiskais cikls ir:

```text
Aizņemta → Iztukšota → Brīva · netīra → Mazgāšana → Brīva · gatava
```

Kad filtrācija/pildīšana atbrīvo fermentācijas tvertni, tā kļūst brīva-netīra. Pirms jaunas partijas ir jāreģistrē mazgāšana, pēc kuras tvertne kļūst brīva-gatava.

Mazgāšanas ķīmijas:

- `S` — sārms;
- `A` — akmensskābe;
- `D` — dezinfekcija.

Akmensskābi drīkst izlaist ne vairāk kā divās secīgās mazgāšanās; trešajā tai jābūt. Sistēma glabā mazgāšanas programmu, operatoru un piezīmi. Tvertņu validācija serverī bloķē jaunas partijas ievadi netīrā vai neaizņemtā/neatbilstošā tvertnē.

## 9. Ikdienas fermentācijas ievade

### 9.1 Mērījums

Parastā mērījuma laukiem ir šāda nozīme:

| Lauks | Vai obligāts | Nozīme |
| --- | --- | --- |
| Datums un laiks | Jā | Kad mērījums faktiski veikts |
| Blīvums | Jā | Hidrometra/blīvuma rādījums, piem. 1014 |
| pH | Jā | Piem. 4,20 |
| Temperatūra | Jā | Faktiskā alus temperatūra °C |
| Spiediens | Nē | Tvertnes galvas telpas manometra gauge spiediens bar |
| CO₂ vol | Nē | Izšķīdušais CO₂ alū, ja faktiski nomērīts |
| CO₂ metode | Ja CO₂ ir nomērīts | Taprite 2701-BCT; jauna ievade un labojuma forma šo metodi fiksē |
| Darbības | Nē | Viena vai vairākas darbības pēc mērījuma |
| Piezīme | Nē | Brīvs paskaidrojums |

CO₂ vērtību nedrīkst ievadīt kā aprēķinātu minējumu, ja tā nav izmērīta. Ja `CO₂ vol` ir ievadīts, `CO₂ metode` jānorāda, lai lietotne var atšķirt mērījumu no nepārbaudīta skaitļa.

### 9.2 Kļūdu kontrole

Lietotne neizlabo datus slepeni. Tā brīdina par, piemēram:

- blīvuma kāpumu, kas neatbilst iepriekšējam mērījumam;
- pH, kas izskatās pēc komata kļūdas, piemēram, `47` nevis `4.7`;
- lielu temperatūras lēcienu;
- spiedienu tuvu 2 bar;
- iespējamu dublikātu;
- atpakaļdatētu vai nākotnes laiku.

Operators drīkst apstiprināt neparastu, bet patiesu mērījumu un pievienot pamatojumu. Brīdinājums nepadara mērījumu nederīgu; tas paliek redzams kvalitātes kolonnā.

### 9.3 Nedēļas nogales

Rutīnas obligātie dienas mērījumi sestdienās un svētdienās netiek ģenerēti. Procesa un drošības darbi tomēr var palikt redzami, ja tiem ir termiņš. Piektdien darbu plānā rāda šodienu un nākamās trīs dienas, lai redzētu nedēļas nogales riskus.

## 10. Darbu plāns un statusi

Katrs darbs ir `work_item` ar vienu no statusiem:

| Statuss | Nozīme |
| --- | --- |
| `todo` | Jāizdara |
| `accepted` | Operators to pieņēmis |
| `completed` | Darbs pabeigts ar mērījuma/darbības pierādījumu |
| `postponed` | Atlikts ar iemeslu un jaunu termiņu |
| `skipped` | Izlaists ar paskaidrojumu |

Atverot paziņojumu, darbs netiek automātiski pieņemts. Operators izvēlas “Pieņemt”. Tas novērš situāciju, kur paziņojuma atvēršana kļūdaini nozīmē atbildības uzņemšanos.

Darbu eskalācijas:

- informācija — nākamajās trīs dienās;
- šodien — šodien veicams;
- kavēts — termiņš pagājis un darbs nav pabeigts.

Paziņojumu drīkst dzēst no saraksta; tehniski tas tiek atzīmēts kā `skipped` ar operatora paskaidrojumu, nevis pazūd bez pēdām.

## 11. Procesa prognoze

No partijas receptes un vēsturiskajiem datiem veido ieteicamos darbus:

- aizgriezt vārstu pie `spund_gravity`;
- Dry Hop 1 pie `dry_hop_gravity`;
- Dry Hop 2 pie `dry_hop_2_gravity`;
- sākt dzesēšanu pie `cooling_gravity`;
- filtrācija un pildīšana pēc procesa beigām.

Ja vēsturiskā prognoze ir acīmredzami neuzticama, piemēram, vidējā darbības diena pārsniedz 28 dienas, to neizmanto. Dry Hop nekad netiek prognozēts ātrāk par 8. fermentācijas dienu; alum ar Dry Hop dzesēšana netiek prognozēta ātrāk par 14. dienu. Šie ir darba plāna drošības minimumi, nevis laboratoriski pierādīti universāli fermentācijas likumi.

## 12. Karbonizācijas palīgs

### 12.1 Ko tas dara

Karbonizācijas palīgs izmanto:

- partijas pildīšanas CO₂ mērķi;
- pēdējā mērījuma temperatūru un manometra spiedienu;
- ja ir, pēdējo Taprite 2701-BCT/izšķīdušā CO₂ mērījumu;
- automātiski atvasinātu alus un galvas telpas tilpumu no tvertnes un partijas tilpuma;
- 15 m augstumu virs jūras līmeņa;
- tvertnes/PRV/spundes 2 bar operacionālo ierobežojumu;
- partijas FG, Dry Hop un dzesēšanas statusu.

Palīgs rāda trīs praktiskus rādītājus:

1. **Manometrs + temperatūra** — teorētisks tīra CO₂ līdzsvara novērtējums vol vienībās.
2. **Izmērītais CO₂** — faktiskais Taprite 2701-BCT rezultāts; vēsturisku ierakstu avota metode netiek pārrakstīta.
3. **Atšķirība** — cik mērījums atšķiras no līdzsvara novērtējuma.

Pēc vismaz pieciem ierakstiem, kuros ir temperatūra, spiediens, CO₂ vol un metode, lietotne rāda vēsturisko vidējo novirzi. Tā ir kalibrācijas/mācīšanās atsauce, nevis automātiska formulas pārrakstīšana vai faktiskā mērījuma aizvietotājs.

### 12.2 Būtiska fizika un drošības nozīme

Spiediens un temperatūra nosaka, cik daudz CO₂ līdzsvarā var būt šķidrumā, ja galvas telpā ir tīrs CO₂ un sistēma ir stabila. Tas nepasaka, cik daudz CO₂ patiesībā ir alū, ja:

- rūgšana vēl turpinās;
- notiek Dry Hop/hop-creep;
- tvertnei ir vai nav ārējs CO₂ regulators;
- notikusi vēdināšana/atgāzēšana;
- galvas telpas gāze nav tīrs CO₂;
- sistēma vēl nav sasniegusi līdzsvaru.

Pasīva spunde ir pārspiediena nolaišanas ierīce. Tā nevar aktīvi uzturēt zemāku spiedienu dzesēšanas laikā un nevar pievadīt CO₂. Tāpēc aukstās fāzes, piemēram, ap 0,5 °C, līdzsvara atsauci nedrīkst automātiski pārvērst par siltas fermentācijas spundes iestatījumu.

### 12.3 Dzesēšanas masas bilances prognoze

Palīgs rēķina slēgtas tvertnes hipotēzi:

```text
kopējā CO₂ masa = alū izšķīdušais CO₂ + galvas telpas CO₂
```

No mērķa CO₂ pie 0,5 °C tas nosaka:

- aukstās, stabilās tvertnes līdzsvara gauge spiediena atsauci;
- kādam siltās fāzes līdzsvara punktam aptuveni atbilst tā pati kopējā CO₂ masa;
- ja ir Taprite 2701-BCT mērījums, kāds CO₂ daudzums slēgtā tvertnē varētu būt pēc atdzesēšanas.

Prognoze ir derīga tikai pieņēmumos: slēgta tvertne, tīrs CO₂ galvas telpā, nav ārēja CO₂ pievada, nav vēdināšanas, nav papildu fermentācijas un nav hop-creep dzesēšanas laikā. Ja kāds pieņēmums nav patiess, rezultāts ir tikai aptuvens.

### 12.4 Dry Hop un liels spiediens

Dry Hop var izraisīt hop-creep un papildu CO₂ veidošanos. Ja pēc Dry Hop pilnībā aizgrieztā tvertnē spiediens tuvojas 2 bar, tas nav stāvoklis, kuru lietotnei jānormalizē. Palīgs rāda riska brīdinājumu. Pareiza rīcība ir izmantot darītavā apstiprinātu kontrolētas spundes/atgāzēšanas procedūru, nevis PRV kā regulēšanas ierīci, un pēc stabilizācijas atkārtoti mērīt CO₂.

Temperatūra 22 °C nevar izmantot to pašu spiediena skaitli kā 17 °C. Lietotne rēķina katrai faktiskajai temperatūrai atsevišķi. Nav universāla “1,45 bar visiem aliem” vai “2,26 vol visās tvertnēs” noteikuma, jo rezultātu maina temperatūra, tilpums, galvas telpa un aktuālā CO₂ masa.

## 13. Analīze

Analīzes sadaļā katram alus tipam rāda:

- pēdējo aktīvo partiju dzeltenā līknē;
- visu pabeigto tā paša alus partiju vidējo baltā līknē;
- blīvumu, pH, temperatūru, spiedienu un CO₂;
- reālus punktus uz līknēm ar uzvednes tekstu par partiju, fermentācijas dienu un vērtību;
- vidējo, normālo diapazonu, ja ir vismaz piecas piemērotas partijas;
- blīvuma un pH krišanās ātrumu;
- šķietamo norūgumu;
- piesardzīgu FG dienas prognozi;
- pirmo būtisko novirzes dienu.

Tukšs mērījuma lauks līknē ir tukšums, nevis nulle. Vidējā līkne izmanto tikai reāli mērītus vai starp reāliem kaimiņpunktiem lineāri interpolējamus datus. Viena vēsturiska, kļūdaina vērtība var būtiski bojāt mazu paraugu; tādēļ kļūdaini mērījumi jāizlabo/dzēš, nevis jāatstāj.

Grafiku pozīcijai ir atsevišķs `chartDay`: daļēja fermentācijas diena, aprēķināta no mērījuma faktiskā laika un `Europe/Riga` pusnakts. Esošais veselais `day` paliek analītikas grupēšanai un aprēķiniem, tāpēc fizikas/vidējo aprēķini nav mainīti. Vairāki mērījumi vienā dienā vairs nepārklājas. PDF izmanto to pašu pozīciju; drukāšanas stili atkārto tabulu galvenes.

## 14. Filtrācija, pildīšana un zudumi

Zudumu ekrāna mērķis nav radīt nepatiesi precīzu bilanci. Galvenie rādītāji ir:

1. partijas nominālais apjoms;
2. caur centrifūgu izgājušie litri pēc bruto skaitītāja.

Centrifūgas bruto skaitītājs var ietvert discharge un tīrīšanas šķidrumu, tāpēc tas nav Dzidrā saņemtais produkta daudzums. UI un PDF uzrāda partijas nominālo apjomu un CF bruto plūsmu; agrākie ievades lauki un datubāzes ieraksti tiek saglabāti, bet no jaunās ievades plūsmas izņemti.

Filtrācijas un pildīšanas cikli var būt vairāki vienai partijai. Pildīšanas dati var glabāt FG, pH, temperatūru un CO₂ katram ciklam. Pēc procesa pabeigšanas tvertne tiek atbrīvota kā netīra, nevis automātiski gatava.

## 15. BeerSmith vēstures imports

Imports pieņem BeerSmith eksportu JSON, XML un `.bsmx` formātā. Mērķis ir saglabāt vēsturi, neizveidojot izdomātus datus.

Imports:

- parso partijas numuru, nosaukumu, tvertni, tilpumu, datumu un procesa piezīmes, ja avots tās satur;
- saglabā tikai avotā atrastos mērījumus;
- tukšu pH, temperatūru, spiedienu, CO₂ vai filtrācijas lauku atstāj tukšu;
- importētās partijas liek vēsturē kā pabeigtas, lai tās neaizņem šodienas tvertni un nerada šodienas darbus;
- ignorē importējamu partiju, ja tās partijas numurs jau eksistē.

Vēsturiskajām BeerSmith piezīmēm ir zemāka datu kvalitāte nekā jaunajai standartizētajai ievadei. Tās ir noderīgas līknēm, bet nedrīkst tikt interpretētas kā pilnīgs laboratorijas žurnāls.

## 16. PDF atskaite

Katras partijas detaļā ir poga “PDF atskaite”. Tā atver drukai optimizētu HTML skatu. Pārlūkā jāizvēlas “Save as PDF”. Atskaite ietver:

- partijas identitāti un receptes mērķus;
- vadības kopsavilkumu;
- aktuālo/partijas līkņu salīdzinājumu ar tā paša alus vēsturi;
- mērījumu tabulu;
- procesa darbību tabulu;
- caur centrifūgu izgājušo daudzumu.

PDF ir vadības un analīzes dokuments. Tas neatceļ darba instrukcijas, kvalitātes laboratorijas mērījumus vai iekārtu drošības procedūras.

Drukas HTML norāda A4 lapas formātu; drukas noteikumi atkārto tabulu galvenes un cenšas nedalīt rindas vai diagrammas. Tas ir pārlūka drukas stils, nevis pierādījums identiskam izkārtojumam visās PDF programmās. Vienas dienas nolasījumu līkņu X ass izmanto Rīgas faktiskos laikus (`chartDay`); mērījuma pamatdiena, vidējās līknes un analītikas aprēķini nemainās.

## 17. Bezsaistes režīms un sinhronizācija

Lietotne glabā lokālo stāvokli IndexedDB. Ja nav interneta, daļu ievades var saglabāt lokāli un izsūtīt vēlāk. Tomēr darbību pieņemšana/pabeigšana ar kopīgu operatoru atbildību prasa internetu, lai divi operatori vienlaikus nevar paņemt vienu darbu.

Sinhronizācijā:

1. klientam ir lokāls notikums ar entītiju, operāciju, ID un sagaidāmo versiju;
2. Supabase RPC validē operatora sesiju;
3. Postgres salīdzina ieraksta versiju;
4. ja versijas neatbilst, atgriež `VERSION_CONFLICT`;
5. klients dažās darba statusa pārejās pārlādē servera stāvokli un vienreiz mēģina vēlreiz;
6. ja konflikts paliek, operators nedrīkst pieņemt, ka lokālais skats ir patiesība.

Procesa darbība un ar to sasaistīts mērījums tiek sūtīti kā `processBundle`, lai serveris tos izpilda vienā transakcijā. Viena mērījuma grupa var saturēt vairākas darbības; katrai darbībai ir savs faktiskais laiks, un tukšs darbības laiks nozīmē mērījuma laiku.

## 18. Web Push un rezerves kopijas

PWA var uzinstalēt no Chrome. Katram datoram/ierīcei Iestatījumos jānospiež sistēmas paziņojumu ieslēgšana. Abonements tiek saglabāts `push_subscriptions` tabulā.

Plānotā Netlify funkcija ir paredzēta palaidei reizi stundā un nosūtīšanai aptuveni 07:00 pēc `Europe/Riga` laika. Tā sūta darbu kopsavilkumu tikai tad, ja ir aktīvi darbi. Pēc dzesēšanas sākšanas rutīnas mērījumi vairs netiek prasīti; paliek filtrācijas/pildīšanas plāns.

Web Push produkcijas gala piegāde konkrētā 07:00 laikā ir jānovēro reālā ierīcē; konfigurēts abonements vai veiksmīgs API tests to pats par sevi nepierāda.

Iestatījumos ir:

- pilns JSON eksports atjaunošanai;
- CSV pārskatīšanai;
- rezerves kopijas pārbaude;
- pirmdienas atgādinājuma darbs eksportam.

Atjaunošanu vispirms drīkst veikt atsevišķā tukšā Supabase testa projektā. Produkcijas atjaunošanas funkcija nav jālieto kā ikdienas “undo”.

## 19. Migrāciju stāvoklis un izvietošana

Migrācijas ir kumulatīvas. Ja produkcija ir atpalikusi, tās jāpalaiž secīgi. Īpaši svarīgās jaunākās migrācijas:

| Migrācija | Kāpēc vajadzīga |
| --- | --- |
| `202611300012_weekend_measurements_and_second_dryhop.sql` | Nedēļas nogales mērījumu politika un Dry Hop 2 |
| `202611300013_fix_batch_upsert_vessel_validation.sql` | Tvertnes aizņemtības validācijas labojums |
| `202611300014_stale_work_items_and_two_dry_hops.sql` | Darbu sinhronizācija, novecojušu darbu apstrāde, Dry Hop 2 |
| `202612080015_delete_active_measurements.sql` | Aktīvu mērījumu dzēšana |
| `202612100016_fix_three_digit_batch_sequence.sql` | Trīsciparu kārtas numuri |
| `202612150017_correct_linked_active_measurements.sql` | Ar darbību saistītu aktīvu kļūdainu mērījumu dzēšana |
| `202612160018_measurement_group.sql` | Mērījuma un vairāku procesa darbību atomiska saglabāšana ar idempotentu pieprasījuma ID |
| `202612160019_edit_measurement.sql` | Aktīva mērījuma versijots labojums ar operatora sesiju, pamatojumu un auditu |

Pēc GitHub `main` izmaiņām jānotiek Netlify deploy. Pirms apgalvot, ka funkcija darbojas produkcijā, ir jāapstiprina:

1. migrācija Supabase SQL Editor izpildījās bez kļūdas;
2. Netlify deploy ir pabeigts un publicē jaunāko commit;
3. pārlūkā redzams jaunais interfeiss;
4. ja raksta datus, Supabase tos patiešām saglabā;
5. ja funkcija skar push, reāls paziņojums ir saņemts konkrētajā ierīcē.

## 20. Ko AI nedrīkst darīt

1. Nedrīkst aizpildīt nezināmu vēsturisko pH, temperatūru, CO₂ vai spiedienu ar “tipisku” vērtību.
2. Nedrīkst pasniegt manometra spiedienu kā faktiski izmērītu CO₂ daudzumu.
3. Nedrīkst ieteikt izmantot PRV kā ikdienas regulēšanas ierīci.
4. Nedrīkst pārvērst aukstās fāzes līdzsvara spiedienu tiešā siltas pasīvās spundes komandā.
5. Nedrīkst apgalvot, ka dzesēšana pati pievieno CO₂. Dzesēšana pārdala jau esošo CO₂ starp alu un galvas telpu; papildu CO₂ rodas tikai no rūgšanas/hop-creep vai ārējas pievades.
6. Nedrīkst atļaut jaunu partiju netīrā vai aizņemtā tvertnē.
7. Nedrīkst atzīmēt darbu par pabeigtu bez attiecīga mērījuma vai procesa darbības pierādījuma.
8. Nedrīkst apgalvot, ka tests, commit vai lokāla būve nozīmē produkcijas deploy vai reālu ierīces darbību.
9. Nedrīkst ievietot Supabase service role vai VAPID privāto atslēgu frontenda kodā, Git vai sarakstē.

## 21. Ieteicamā darba secība nākotnes AI

1. Vispirms pārbaudi `git status`, jaunāko commit un attiecīgās migrācijas.
2. Pirms procesu loģikas maiņas izlasi `src/domain.js`, `src/analytics.js`, `src/main.js` un `src/sync.js`.
3. Ja mainās datubāzes uzvedība, izveido jaunu numurētu Supabase migrāciju; nemaini vecu jau iespējams palaistu migrāciju.
4. Ja mainās mērījumu vai CO₂ loģika, pievieno vienību testu `tests/analytics.test.js` vai `tests/domain.test.js`.
5. Palaid `npm test` un `npm run build` vienu reizi pēc nozīmīgās izmaiņas.
6. Skaidri atšķir: implementēts lokāli, nosūtīts uz GitHub, deployots Netlify, migrācija palaista Supabase, pārbaudīts produkcijā.
7. Ja vajag labot vēsturisku datu kļūdu, dzēs kļūdaino aktīvās partijas mērījumu un ievadi pareizo ar faktisko vēsturisko datumu/laiku; neievadi mākslīgu kompensējošu rindu.

## 22. Pašreiz zināmie ierobežojumi

- CO₂ mācīšanās balstās uz mazu, darītavas specifisku mērījumu paraugu; tā nevar aizstāt laboratorijas mērījumu.
- Dzesēšanas modelis nav automātisks spundes regulators un nevar prognozēt hop-creep vai atlikušās rūgšanas radīto CO₂.
- BeerSmith importē tikai to, kas ir avotā; vecās piezīmes ir nevienmērīgas kvalitātes.
- PDF ģenerē pārlūks, tādēļ gala PDF precīzs izkārtojums var atšķirties atkarībā no pārlūka drukas dialoga.
- Web Push reālā plānotā piegāde ir jāverificē katrā ierīcē, arī tad, ja abonements jau ir tabulā.

## 23. BrewTracker Pro 2.0 UI/UX lokālā pārbaude (2026-12-16)

- `docs/plans/BREWTRACKER_UI_UX_2_PROGRESS.md` ir aktuālais pierādījumu žurnāls; `docs/BREWTRACKER_USER_GUIDE.md` ir operatora pamācība.
- Pievienots pārlūka apgaitas stāvoklis pēc darītavas/operatora lokālajā `localStorage`. Tas atjaunojas tajā pašā pārlūkā pēc pārlādes, bet nav sinhronizēts starp ierīcēm vai serveri.
- PIN pārbaudes kļūdas saglabā operatora izvēli. Aktīvās sesijas pogā redzams operators, un maiņas darbība vispirms atsauc esošo sesiju caur esošo `revoke_operator_session` RPC.
- Analīzes diagrammu prezentācijai integrēts `src/chart-presentation.js` no saglabātā `stash@{0}`. Tas pārtrauc līniju pie trūkstošiem dienu mērījumiem, rāda tikai ierakstītas fāzes un izmanto Rīgas laiku rīkpadomiem. Stash paliek kā rezerves kopija.
- Vēsturē pievienoti lokāli meklēšanas/alus/datuma filtri; trūkstošie vārīšanas datumi paliek nezināmi.
- Pārbaudes pēc šīm izmaiņām: Chrome E2E 390×844 un 1365×900; Vitest 121/121; `scripts/test-measurement-group.mjs` PGlite migrāciju regresija; Vite build ar 397,71 kB sākuma JS chunk un bez 500 kB brīdinājuma.
- Šie rezultāti apliecina tikai lokālu kodu/testa vidi. Tie neapliecina migrācijas produkcijā, GitHub push vai Netlify deploy, reālu lietotāja mērījuma saglabāšanu, PWA instalāciju vai 07:00 `Europe/Riga` Push piegādi.

## 16.12.2026 · UI/UX 2.0 Goal turpinājums

- Lokālais statusa žurnāls ir `docs/plans/BREWTRACKER_UI_UX_2_PROGRESS.md`; jaunākās implementācijas ietver līdz divām izvēlamām vēsturiskām līknēm, skāriena datu punkta nolasīšanu, partijas CSV, lokālas lasāmības/neaktivitātes preferences un auditētu CO₂ ierīces kalibrācijas žurnālu.
- Jaunās migrācijas ir `supabase/migrations/202612160018_measurement_group.sql`, `202612160019_edit_measurement.sql` un `202612160020_co2_calibration_log.sql`; secība ir 018 → 019 → 020. Tās lokāli pārbaudītas PGlite sintētiskā vidē, ne produkcijā. Atsevišķs Supabase testa projekts nav obligāts, bet tas izolē RLS/autentifikācijas un rezerves kopijas atjaunošanas pārbaudes no darba datiem.
- Tvertņu QR darbība un tās pakotne ir noņemtas pēc operatora pieprasījuma. Nekas neizmaina karbonizācijas vai zudumu fiziku. CSV izlaiž trūkstošus mērījumus kā tukšus.
- Jaunai partijai rūgšanas temperatūru var saglabāt kā izvēles plāna vērtību. Tā atrodas atsevišķā `batches.fermentation_temperature_c` laukā un netiek ievietota faktisko temperatūras mērījumu līknē. Migrācija `202612170021_batch_fermentation_temperature.sql` seko pēc 018–020 un vēl nav piemērota produkcijā.
- E2E API ir pārtverts un lieto tikai sintētiskus datus. Neuztvert lokālo PGlite migrāciju pārbaudi kā produkcijas RLS, Netlify, PWA, Push vai rezerves atjaunošanas pierādījumu. Šie kontrolpunkti ir uzskaitīti progresa un operatīvās izcilības plānā.


## 24. Lietotāja apstiprinātie UI precizējumi (2026-12-16)

- Mērījumu vēsture paliek kompakta tabula ar vienu rindu katram mērījumam arī telefonā (horizontāli ritināma), nevis sākotnēji iecerētās kartītes. Labot/dzēst darbībām ir 44 px pieskāriena laukums un tās netiek aizsegtas ar fiksēto mobilo navigāciju.
- Mērījuma labošanas dialogu var aizvērt ar X, Atcelt, Escape vai klikšķi uz aizseguma; obligāti lauki ierobežo tikai saglabāšanu.
- CO₂ jaunu mērījumu metode ir fiksēta Taprite 2701-BCT. Vēsturisku mērījumu iepriekš ierakstīto metodi automātiski nepārraksta.
- No darba/push ģenerēšanas noņemts automātisks uzdevums filtrēt nākamo daļu uz Dzidru. Operators filtrē/pilda partijas skatā pēc faktiskas vajadzības. Vēstures pamatota Dry Hop/vārsta/dzesēšanas prognoze saglabājas; ceturtdien un piektdien tā izceļ nedēļas nogales darbus.
- Analīzes X etiķetes tagad ir uz tā paša platuma kā grafika faktiskā datu zona; Y mērogs, trūkstošie punkti un CO₂/spiediena/dzesēšanas aprēķini nav mainīti. Partijas PDF rāda ievadīto FG mērķi, nevis paredzēto sasniegšanas dienu.
- `npm run test:e2e && npm test && npm run build` iziet: Chrome E2E 390×844 un 1365×900; Vitest 126 testi / 25 faili; sākuma JS 407,01 kB bez 500 kB brīdinājuma. `node scripts/test-measurement-group.mjs` izvada “Atomic group regression passed”.
- Šī ir lokālā koda pārbaude. Atsevišķa Supabase testa projekta nav; RLS un backup atjaunošanas pierādījumi tādēļ paliek atvērti. Produkcijas migrāciju/deploy, PWA un 07:00 Push šajā darbā nepārbaudīja.
