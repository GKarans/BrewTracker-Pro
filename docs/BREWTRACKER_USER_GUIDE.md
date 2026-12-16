# BrewTracker Pro — īsā lietotāja pamācība

Šī pamācība apraksta lietotnes esošo uzvedību pēc 2026-12-16 lokālā koda pārbaudes. Tā nav produkcijas deploy apliecinājums.

## 1. Ieeja un operatora sesija

1. Ieiet ar kopīgo darītavas kontu.
2. Izvēlēties savu operatora profilu un ievadīt PIN. Kļūdaina PIN gadījumā profils paliek izvēlēts, lai varētu mēģināt vēlreiz.
3. Augšējā joslā redzams aktīvais operators un sesijas statuss. Nospiežot to, var droši beigt pašreizējo operatora sesiju un pārslēgties uz citu operatoru vai iziet no kopīgā konta.
4. Sesijas pārslēgšana tiešsaistes projektā vispirms atsauc esošo sesiju serverī. Ja to nevar izdarīt, lietotne sesiju neatceļ lokāli un parāda kļūdu.

## 2. Tvertnes un apgaita

- Tvertņu pārskatā aktīvās tvertnes tiek kārtotas pēc atvērtā darba steidzamības, vienādos gadījumos — pēc tvertnes numura. Var pārslēgt tvertņu filtrus un kartīšu/saraksta skatu.
- Brīva, tīra tvertne ir pieejama jaunai partijai. Brīva, netīra tvertne ir jāmazgā; mazgāšanas žurnālā reģistrē S (sārms), A (akmensskābe) un D (dezinfekcija). Servera validācija joprojām bloķē partijas ievietošanu netīrā tvertnē.
- “Sākt apgaitu” ļauj izvēlēties aktīvās tvertnes. Apmeklēšana, izlaišana, pašreizējā vieta un beigu kopsavilkums saglabājas šajā pārlūkā pēc pārlādes, piesaistīti darītavai un operatoram. Šis progress pašlaik netiek sinhronizēts starp ierīcēm; pabeigta apgaita jāaizver, lai sāktu jaunu.

## 3. Mērījums, darbība un kļūdas labošana

- Partijas skatā ievadīt faktisko mērījuma laiku un izmērītos laukus. Iepriekšējais ieraksts redzams kā atsauce; tas netiek pārkopēts jaunajā formā. Tukšs lauks nozīmē “nav mērīts”, nevis nulli.
- Blīvumu var ievadīt kā SG (piem., `1,054` vai `1.054`) vai punktus (`1054`). Decimāldaļām pieņem komatu un punktu. Ja pH izskatās pēc komata kļūdas, lietotne piedāvā pārbaudāmu labojumu; to nepiemēro pati.
- Vienā saglabāšanā atzīmēt vairākas pēc mērījuma veiktas darbības. Katrai var ievadīt savu faktisko laiku. Darbības laiks, mērījuma laiks un ieraksta izveidošanas laiks ir atsevišķi.
- Melnraksts tiek turēts atsevišķi darītavai, operatoram un partijai. Bezsaistes ieraksts tiek marķēts kā gaidošs nosūtīšanai; to nevajag ievadīt atkārtoti. Noraidītu ierakstu var atgūt, pārskatīt un nosūtīt atkārtoti.
- Pabeigtas partijas mērījumus šajā ievades ekrānā nelabo. Aktīvas partijas vēsturē izvēlēties “Labot” vai dzēšanu. Labojumam vajag pamatojumu; tas saglabā mērījuma ID un darbību saites, bet serveris pārbauda operatora sesiju un ieraksta auditu. Dzēsts mērījums vairs neietilpst analīzē; ievadīts vai labots atpakaļdatums tiek analizēts pēc faktiskā laika.
- Darbu atvērt nenozīmē pieņemt. Pieņemšana, izpilde, atlikšana un izlaišana ir atsevišķi stāvokļi. Paziņojuma aizvēršana nav darba izpilde.

## 4. Analīze

- Dzeltenā līkne rāda izvēlēto aktīvo partiju, baltā — pabeigto tā paša alus partiju vidējo. Vidējā izkliede tiek rādīta tikai pie pietiekama datu skaita.
- Tukši dati netiek aizstāti. Ja starp novērojumiem ir dienu pārtraukums, līnija to vairs nesavieno tā, it kā pa vidu būtu mērījums. Vienas dienas vairāki punkti izvietoti pēc to faktiskā laika Rīgā.
- Punktu var fokusēt vai uz tā uzvest peli; norādē ir partija, mērījuma laiks, fermentācijas diena, rādītājs un mērvienība. Procesa orientieri rodas tikai no saglabātām vārsta, DH1/DH2, dzesēšanas vai pildīšanas darbībām.
- Temperatūra un spiediens ir mērījumi/indikatori, nevis vadības komandas.

## 5. CO₂ padomdevējs

Padomdevējā atšķirt trīs lietas: faktiski izmērīto izšķīdušo CO₂ ar ierīces/metodes nosaukumu; teorētisko līdzsvara atsauci pie izmērītās temperatūras un spiediena; un dzesēšanas masas bilances prognozi ar tās pieņēmumiem. Prognoze neaizstāj alus CO₂ mērījumu un pati nemaina mērījuma ierakstu.

2 bar ir konfigurēti ekspluatācijas griesti, nevis tvertnes sertifikāts. Zemāka tvertnes, PRV vai spundes robeža vienmēr dominē. Pasīva spunde tikai nolaiž pārsniegto spiedienu — tā nav aktīva spiediena vadība un nepievada CO₂. Nelieto teorētisko atsauci kā automātisku vārsta komandu; seko brūža apstiprinātajai procedūrai un pārbaudi CO₂ ar piemērotu mērījumu.

## 6. Vēsture, PDF un rezerves kopija

- Vēsturē meklēt pēc alus, partijas numura vai tvertnes, filtrēt pēc alus un vārīšanas datuma. Bez datuma palikušu vēstures ierakstu datums netiek izdomāts.
- Partijas PDF ir pārlūka drukas atskaite; drukas logā izvēlēties “Saglabāt kā PDF”. A4 izkārtojumā tabulu galvenes atkārtojas jaunā lapā, bet tabulas rindas un diagrammas tiek turētas kopā, cik atļauj pārlūka drukas dzinis. Filtrācijas sadaļā ir CF bruto caurplūde litros; tā nav Dzidrā saņemtais neto apjoms. PDF ģenerēšana pati par sevi nepierāda, ka fails ir saglabāts.
- Iestatījumos JSON ir atjaunošanai paredzēts eksports, CSV — pārskatīšanai. Pirms faktiskas atjaunošanas vispirms pārbauda failu atsevišķā testa Supabase projektā. Eksporta/rezerves kopijas statuss nav tas pats, kas pierādīta ārēja kopija.

## 6.1. Tvertņu QR, partijas CSV un CO₂ ierīces kalibrācija

- Tvertnes QR kods atver lietotnes saiti uz attiecīgo tvertni. Joprojām jāielogojas un jāievada operatora PIN; QR kods nav piekļuves atslēga. Ja tvertnē ir aktīva partija, saite pēc autorizācijas atver tās skatu.
- Partijas skatā poga “CSV dati” lejupielādē tikai izvēlētās partijas mērījumus un procesa darbības. CSV atsevišķi uzrāda mērījuma/darbības laiku un ieraksta izveides laiku; tukšs lauks nozīmē, ka avotā vērtības nav.
- Iestatījumu sadaļā “CO₂ aprīkojums” var reģistrēt ierīces faktisko kalibrēšanu. Tas ir auditēts aprīkojuma ieraksts, un tas pats par sevi nemaina alus CO₂ mērījumus vai aprēķinus. Kalibrācijas žurnālam vajadzīga tiešsaistes sesija un datubāzes migrācija 020.
- “Lasāmība un sesijas bloķēšana” saglabā kontrasta, teksta izmēra un neaktivitātes bloķēšanas preferences šajā pārlūkā. Bloķēšana ir lokāla; citā ierīcē tā nepārceļas.

## 7. Izlaišanas robežas

Lokālais testu gājiens nav produkcijas pārbaude. Pirms jaunā klienta izvietošanas pārbaudīt migrāciju secību un palaist trūkstošās migrācijas; šajā izmaiņu kopā tās netika izpildītas produkcijas datubāzē. Pēc Netlify deploy pārbaudīt reālu PIN sesiju, drošu sesijas maiņu, mērījuma saglabāšanu un pārlādes atjaunošanu. PWA instalēšana un 07:00 `Europe/Riga` Web Push jāpārbauda konkrētā ierīcē un tīklā.
