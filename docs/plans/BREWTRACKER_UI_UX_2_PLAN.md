# BrewTracker Pro 2.0 — UI/UX ieviešanas plāns

Datums: 16.12.2026. Statuss: izvērtēts plāns; ieviešana vēl nav apstiprināta kā pabeigta.

## Mērķis

Padarīt BrewTracker ērtu ikdienas darbam darītavā: uzreiz saprast, kas jādara, ātri un precīzi ievadīt mērījumus, reģistrēt vairākas darbības bez datu dublēšanas, salīdzināt rūgšanu ar vēsturi un saņemt saprotamu CO₂ pārskatu. Saglabāt esošos datus, importu, operatoru uzskaiti, bezsaistes rindu, darbu vēsturi un aprēķinu izsekojamību.

Pamats: divi lietotāja iesniegtie AI priekšlikumi, pieci mobilo ekrānu maketi, darbvirsmas makets, līdzšinējās prasības un esošā projekta kods. Maketu dati, datumi un skaitļi ir ilustrācijas, nevis importējami fakti.

Šis ir BrewTracker projekts. Sarakstē ievietotās AuraNet/CivicWeb Rust, P2P un binārā protokola prasības attiecas uz citu projektu; tās nav pamats BrewTracker pārrakstīšanai.

## Izvērtējums

| Priekšlikums | Lēmums un pamatojums |
|---|---|
| Tumši zaļš dizains, dzintara akcents, lielāki skaitļi | Ieviest; saglabā pazīstamo identitāti un uzlabo lasāmību. |
| Aktīvās tvertnes pirmās, tukšās kompaktas, filtri | Ieviest; ikdienā svarīgais kļūst redzams bez garas ritināšanas. |
| Apgaita un iepriekšējais mērījums | Ieviest; samazina klikšķus un pārrakstīšanās kļūdas. Iepriekšējos skaitļus automātiski neievada jaunajā mērījumā. |
| Vairākas darbības vienā ievadē | Pabeigt korekti, saglabājot vienu mērījumu un atsevišķus darbību laikus. |
| Melnraksti, saglabāšanas un sinhronizācijas statuss | Ieviest pirms apgaitas; citādi ātra pāriešana var paslēpt nesaglabātus datus. |
| Vienota grafiku ass, apaļi punkti, pieskāriena rīkpadomi | Ieviest visiem rādītājiem. |
| Vidējā un standartnovirzes josla | Ieviest ar dalībnieku skaitu un datu pietiekamības nosacījumiem; SD nav sertificēta kvalitātes robeža. |
| CO₂ trīs skaitļu pārskats un temperatūras scenārijs | Ieviest, nodalot izmērīto, teorētisko un vēsturisko starpību. |
| Zaļš “drošs spiediens” | Pārveidot par “zem norādītā limita”; krāsa nevar apliecināt iekārtas drošumu. |
| Fiksēta vārsts → DH → dzesēšana secība visiem aliem | Neieviest universāli; secība atkarīga no receptes un faktiskām darbībām. |
| pH 47 apstiprināšana kā patiess mērījums | Neieviest; piedāvāt skaidri apstiprināmu 4,70 labojumu. Fiziski nederīgus datus nepadarīt derīgus ar ķeksi. |
| Rūgšanas progresa procents | Aizstāt ar faktiskām procesa fāzēm; sasniegts FG nenozīmē, ka visi darbi pabeigti. |
| Pilnīga arhitektūras pārrakstīšana, jaunas lomas un servisi | Atlikt; tas nepalīdz ātri un saudzīgi uzlabot esošo lietotni. |

## Nemaināmie nosacījumi

- Trūkstošs mērījums paliek tukšs, nevis 0. Aprēķins netiek ierakstīts kā faktiski nomērīta vērtība.
- Dzēsts kļūdains mērījums nepiedalās analīzē; jaunais labotais mērījums piedalās atbilstoši faktiskajam mērījuma laikam, arī ievadīts ar atpakaļejošu datumu.
- Darbības veikšanas laiks, mērījuma laiks un ieraksta izveidošanas laiks ir atšķirīgi jēdzieni.
- Nepārveidot importētos vēstures ierakstus, partiju identifikatorus vai tvertņu apjomus tikai dizaina dēļ.
- Dienas rutīnas mērījumus nedēļas nogalē neprasīt; tehnoloģisku darbību termiņus klusām nepārcelt uz pirmdienu.
- Saglabāt DH1 un DH2, esošo aktīvo partiju darbības, daļēju filtrēšanu un Dzidras procesu.
- Tvertņu dati un FG izmanto jau ievadīto informāciju. Mērķa FG un ar mērījumiem apstiprināts terminālais FG vizuāli jāatšķir.
- Vārkatla atlikums ir aplēse 150 l pēc katra 2 t vārījuma. CF skaitītājs ir bruto caurplūde, ieskaitot discharge; tas nav automātiski Dzidrā saņemtais apjoms.
- Paziņojuma aizvēršana nav darba izpilde. Darba pieņemšana ir apzināta darbība.
- UI pārmaiņas neatceļ esošo autentifikāciju, datu piekļuves pārbaudes vai operatoru auditu.

## 0. posms — esošā stāvokļa fiksēšana

1. Fiksēt pašreizējo commit, lokālās izmaiņas, pieejamo datubāzes migrāciju sarakstu un to, kuras migrācijas tiešām izpildītas vidē, ja šī informācija ir pieejama.
2. Salīdzināt esošos ekrānus ar plānu; jau strādājošo uzlabot, neveidot paralēlas ievades vai analīzes sistēmas.
3. Sagatavot anonimizētus piemērus: aktīva partija, DH divos posmos, auksts alus, daļēja filtrācija, netīra tvertne, nepilnīga vēsture un bezsaistes rinda.
4. Pirms datu izmaiņām nodrošināt atjaunošanas ceļu. UI izmaiņām izmantot atsevišķus pārskatāmus commit; migrācijas veidot papildinošas.

Koda pārbaudē konstatēts: grafiks izmanto SVG `preserveAspectRatio="none"`; vairāku darbību saglabāšana `submitMeasurement` veic vairākus secīgus pieprasījumus. Pirmais jānovērtē kopā ar stilu un punktu attēlojumu, otrais rada daļējas saglabāšanas risku. Dzēšana aktīvajām partijām saglabā saistīto darbību vēsturē. Šīs detaļas nevar atrisināt tikai ar jauniem CSS stiliem.

Gatavs, kad ir skaidrs pārbaudīts sākumstāvoklis un identificētas vajadzīgās datu/API izmaiņas. Tas nav apliecinājums produkcijas darbībai.

## 1. posms — kopīgs dizaina pamats un navigācija

- Vienotas krāsas, teksta izmēri, atstarpes, laukiem un pogām kopīgi komponenti/stili. Dzintars — galvenā darbība/šodien; sarkans — kavējums/kļūda; zils — process/prognoze; zaļš — apstiprināts statuss.
- Statusu vienmēr papildina teksts vai ikona. Vismaz 44 × 44 px pieskāriena laukums; svarīgās saglabāšanas pogas lielākas.
- Lasāms sekundārais teksts, tastatūras fokuss, dialogu fokusa pārvaldība un ekrānlasītāja nosaukumi. Neieviest obligātas animācijas.
- Mobilajā apakšējā navigācija, darbvirsmā augšējā. Fiksētas joslas neaizsedz laukus, kļūdas vai pēdējo pogu.
- Augsta kontrasta/teksta izmēra iestatījums; gaišo režīmu pievienot pēc kopīgo komponentu sakārtošanas, pārbaudot visus ekrānus.
- Bīstamas darbības pārvietot uz atsevišķu izvēlni ar skaidru apstiprinājumu. PDF paliek viegli sasniedzams.

Gatavs, kad 360 px telefonā, planšetē un darbvirsmā nav lapas horizontālas pārplūdes, nogrieztu pogu vai nelasāmu stāvokļu.

## 2. posms — mērījumi, darbības un saglabāšana

- Virs formas iepriekšējā mērījuma vērtības un precīzs laiks; jaunie lauki sākotnēji tukši.
- Pieņemt komatu/punktu un SG 1014/1.014, parādot atpazīto vērtību. °P automātiski neminēt.
- 24 h laiks, brīvi izvēlams pagātnes datums, “Tagad” un “Vakar” ar redzamu rezultātu. Darītavas laika josla Europe/Riga.
- Reāllaika palīdzība, saglabājot servera validāciju. Iespējamu anomāliju var apstiprināt ar pamatojumu; neiespējamas vērtības jāizlabo.
- CO₂ metode nepieciešama jaunam faktiskam CO₂ mērījumam. Vēsturiskus ierakstus ar nezināmu metodi parādīt godīgi, neveidot izdomātu metodi.
- Vienā mērījumā izvēlēties vairākas darbības. Vēlāk veiktu darbību reģistrēt atsevišķi un pēc vajadzības piesaistīt jau saglabātu mērījumu, neveidojot tā kopiju.
- Pie saistīta agrāka mērījuma rādīt tā laiku: rīta temperatūra/spiediens nav pēcpusdienas mērījums. Atļaut darbību reģistrēt bez jauna mērījuma, ja domēna prasības to pieļauj.
- Mērījumu un vairāku darbību sasaisti saglabāt atomiski serverī ar atkārtota pieprasījuma aizsardzību. Pārtraukums nedrīkst radīt pusi izpildītu darbību komplekta vai dublikātus.
- Melnraksti pēc partijas un operatora; tie saglabājas pie navigācijas/sesijas pārslēgšanas, bet netiek sajaukti starp operatoriem. Dzēst melnrakstu tikai pēc apstiprinātas saglabāšanas vai lietotāja izvēles.
- Skaidri statusi: “Saglabāts ierīcē, gaida nosūtīšanu”, “Saglabāts serverī”, “Nosūtīšana neizdevās”. Savienojums pats par sevi nenozīmē sinhronizāciju.
- Konflikta gadījumā atsvaidzināt servera stāvokli un saglabāt melnrakstu; parādīt atšķirību un atbilstošās izvēles, nepārrakstīt svešas izmaiņas klusām.
- Mērījumu vēsture ir kompakta tabula ar vienu rindu katram mērījumam gan telefonā, gan datorā; telefonā to var ritināt horizontāli. Lietotājs vēlāk skaidri izvēlējās iepriekšējo vienas rindas izkārtojumu, tāpēc tas aizstāj sākotnējo kartīšu ideju. Labot/dzēst pogas ir sasniedzamas un vismaz 44 × 44 px. Saistītu darbību un kļūdaina mērījuma labojumu atšķirt; dzēšot parādīt, kas paliks vēsturē.

Gatavs, kad viens mērījums ar DH1 + vārstu + dzesēšanu nerada trīs mērījumus; saglabāšana un atkārtošana ir konsekventa; izlabotie dati pārrēķina analīzi.

## 3. posms — tvertņu pārskats un apgaita

- Augšā šodienas un kavētie darbi; atsevišķs nākamo trīs dienu pārskats. Vienāda skaitīšanas loģika ar darbu plānu un zvaniņu.
- Aktīvās tvertnes pēc steidzamības ar stabilu papildu kārtošanu pēc numura. Filtri: visas, aktīvās, gatavās, mazgājamās; režīmi kartītes/saraksts.
- Aktīvā kartītē: alus, partijas numurs, tvertne, apjoms, diena, pēdējie faktiskie rādītāji un laiks, nākamais darbs, prognozes marķējums, poga “Mērījums”.
- Fāžu josla rāda faktiski reģistrētas darbības un konkrētās receptes DH posmus. Tā nav obligāta lineāra secība vai izdomāts procents.
- Brīvās tvertnes kompaktas. Netīrās atsevišķi ar mazgāšanas pogu, S/A/D paskaidrojumu un skābes izlaišanas skaitītāju. Pēc divām izlaistām skābes mazgāšanām nākamajā ciklā skābe obligāta.
- Dzidra redzama atsevišķi; kopējie skaitļi sakrīt ar visām attēlotajām tvertnēm. “Pārnests statuss” netiek pārvērsts izdomātā mazgāšanas datumā.
- “Sākt apgaitu”: izvēlētās aktīvās tvertnes, progress, izlaist tvertni, saglabāt un nākamā, beigās kopsavilkums par serverī saglabāto un rindā gaidošo.
- QR tvertnes saite atver tās pašreizējo partiju vai brīvās tvertnes skatu, saglabājot parasto pieslēgšanos.

Gatavs, kad apgaitu var iziet ar telefonu bez vērtību dublēšanas un nezaudējot nepabeigtu ievadi.

## 4. posms — darbu plāns un paziņojumi

- Vienoti bloki “Kavēts”, “Šodien”, “Nākamās 3 dienas”, “Vēlāk”; darba statuss un termiņš nav viens un tas pats.
- Pieņemt/izpildīt/atlikt/izlaist pie darba, ar operatoru un laiku. Atlikšanai iemesla izvēles un jauns datums; izlaišanai iemesls. Izpilde prasa darbībai vajadzīgos datus.
- Paziņojumu notīrīšana atsevišķa no procesa darba izlaišanas. Rutīnas vecos nedēļas nogales atgādinājumus nerādīt kā jaunus obligātus mērījumus.
- Redzama atlikto, izlaisto un izpildīto darbu vēsture; paziņojuma lasīšana darbu nepieņem.
- Prognozes marķēt ar pamatu un ticamības ierobežojumiem. Neloģiskus vēsturiskus datumus nevidējot bez pārbaudes. Ievērot konkrētās receptes un faktisko darbību ierobežojumus, nevis universālu vārsta/DH secību.
- Piektdienā ērti redzama nedēļas nogale. Prognoze nedod automātisku atļauju tehnoloģisku darbu veikt agrāk.

Gatavs, kad visas vietas rāda vienu darba stāvokli un vecs atgādinājums nevar atkal parādīties kā jauns pēc sinhronizācijas.

## 5. posms — analīze

- Dzeltena izvēlētās aktīvās partijas līkne, balta iepriekš pabeigto tā paša alus partiju vidējā. Aktīvo partiju neiekļaut tās salīdzinājuma vidējā.
- Izvēlēties pēdējos piecus vai 1–2 konkrētus vēsturiskus vārījumus papildu salīdzinājumam. Slāņi: aktīvā, vidējā, izkliede, darbības, izvēlētās partijas.
- Katram rādītājam savs faktiski izmantoto partiju un punktu skaits. Trūkstoši dati nav nulles; nevilkt prognozētu turpinājumu kā faktisku līkni.
- Vienāda fermentācijas laika ass, saglabājot arī stundas un vairākus mērījumus vienā dienā. Vienāda biezuma līnijas, apaļi punkti neatkarīgi no ekrāna proporcijām.
- Pieskāriens/velkams kursors telefonā, pele un tastatūra datorā. Rīkpadomā diena, datums/laiks, mērījums, metode, salīdzināmais vidējais un starpība; interpolāciju skaidri atšķirt no nomērīta punkta.
- Darbību marķieri faktiskajā laikā: vārsts, DH1/DH2, dzesēšana. Nekļūdīties, ja vairākas darbības vienā dienā.
- SD joslu saukt par vēsturisko izkliedi, ar datu pietiekamības nosacījumu. Retiem datiem pateikt, kā trūkst; neapgalvot apstiprinātu kvalitātes novirzi.
- Kopsavilkumā blīvuma/pH ātrums ar periodu, šķietamais norūgums, pamatota FG prognoze un novirzes. Paskaidrojumi vienā atveramā blokā.

Gatavs, kad labojums/dzēšana maina līknes, PDF un kopsavilkumu vienādi; neviena līkne neizmanto izdzēstu vai izdomātu punktu.

## 6. posms — īss un saprotams CO₂ palīgs

- Partijā kompakts bloks, pilns pārskats atverams atsevišķi. Vispirms mērķis, aktuālais izmērītais CO₂ un atšķirība pret mērķi, ar datumu/metodi.
- Trīs skaidri atšķirti lielumi: temperatūras/manometra teorētiskais līdzsvars; faktiski izmērītais CO₂; savstarpējā starpība tikai salīdzināmiem mērījumiem.
- Nesalīdzināt dažādu brīžu rādītājus kā vienlaicīgu novirzi. Nulles un tukšas vērtības apstrādāt atšķirīgi. Ārpus formulas robežām rādīt ierobežojumu.
- Vēsturisko starpību apkopot pēc datu salīdzināmības, fāzes un metodes. Sākumā tā ir diagnostika, nevis pierādīti precīzs pašmācošs modelis. Kalibrācijas žurnāla minimālais ieraksts: ierīce, datums, piezīme; tas pats par sevi neizlabo agrākus datus.
- Temperatūras “Kas, ja…” scenārijs ir tikai skatāms aprēķins, nepārraksta partijas mērījumus. Parādīt mērķa līdzsvara atsauci un slēgtas tvertnes masas bilances prognozi kā atšķirīgus rezultātus.
- Dzesēšanas prognozes pieņēmumi vienā atveramā sadaļā. Esošs mērķa pārsniegums un nepilnīgi dati redzami uzreiz; paziņojums atbilst pašreizējai fāzei, nevis aukstam alum saka “pirms dzesēšanas”.
- Spiediena josla attēlo norādītās robežas un to avotu. 2 bar nav automātisks sertifikāts; galvas telpas aplēse nav kalibrēts tilpums. Nav automātisku vārsta vadības komandu.
- Aprēķinu fiziku nemainīt dizaina vārdā. Atklātas datu derīguma kļūdas labot atsevišķi ar mērķētu pārbaudi.

Gatavs, kad operators vienā skatā atšķir faktu, atsauci un prognozi, un scenārijs nevar kļūt par jaunu faktisku mērījumu.

## 7. posms — vēsture, PDF, operatori un iestatījumi

- Vēstures meklēšana un filtri pēc alus, partijas, perioda; tukšos kopsavilkumus saspiest. CF salīdzinājumā lietot bruto caurplūdi, neizdomāt neto zudumus.
- Vienas partijas CSV; PDF īsā partijas pase un pilnā atskaite ar tiem pašiem datiem un grafikiem. A4 drukas stils, saprātīgi lappušu pārtraukumi, atkārtotas tabulu galvenes; lapu numerāciju pārbaudīt izvēlētajā drukas risinājumā, nesolīt nepārbaudītu pārlūka iespēju.
- PDF izmērītais atšķiras no aplēsēm; filtrācijas sadaļā tikai CF litri un īsa bruto skaidrojoša piezīme. Nav veco tukšo zudumu tabulu.
- Operatoru izvēles flīzes, ērta PIN ievade un pārslēgšana bez kopīgā konta atslēgšanas. Pārbaudīt autofill cēloni, unikālus lauku nosaukumus un pareizos autocomplete atribūtus.
- Neaktivitātes bloķēšana tikai konfigurējama, ar melnrakstu saglabāšanu. Nepārveidot autentifikācijas arhitektūru šī plāna ietvaros.
- Iestatījumos savienojums, rindas ieraksti, pēdējā zināmā sinhronizācija, versija, push abonēšanas statuss, rezerves kopijas eksporta/pārbaudes statuss. “Piegādāts” rādīt tikai ar piegādes pierādījumu, nevis tikai veiksmīgu nosūtīšanas pieprasījumu.
- Jaunas lietotnes versijas paziņojums; neatjaunot lapu automātiski, kamēr ir nesaglabāts melnraksts vai neizsūtīta rinda.
- Īsa atjaunota lietotāja pamācība un AI handover atbilstoši faktiskajai implementācijai.

## Atlikts ārpus šī Goal

Izejvielu/rauga noliktava, nodokļu atskaites, sensoru integrācija, foto krātuve, Telegram/e-pasta rezerves kanāli, jauna lomu sistēma, publiskās reģistrācijas politikas pārbūve, servera PDF infrastruktūra, obligāta TypeScript migrācija, jauni monitoringa servisi un pilns tvertņu Gantt. Tie ir atsevišķi produkti vai infrastruktūras izmaiņas. Esošu konkrētu ievainojamību neignorēt, bet nepārveidot visu projektu hipotētisku risku dēļ.

Arī automātiska partiju numuru ģenerēšana/klonēšana, ABV/°P paplašinājums, degustāciju un pildījumu formātu moduļi paliek vēlāk: tie prasa atsevišķu datu semantiku, ne tikai jaunu dizainu. Perioda vadības atskaites var pievienot pēc vienas partijas atskaites stabilizēšanas.

## Pārbaudes un izlaišana

1. Katram posmam viena mērķēta pārbaude attiecīgajai loģikai un build. Veiksmīgās pārbaudes neatkārtot bez koda izmaiņām vai jauna iemesla.
2. Vizuālās pārbaudes telefonā, planšetē un darbvirsmā ar reāliem garumiem un tukšiem datiem; pārbaudīt arī tastatūru un mobilā ekrāna tastatūru.
3. Kritiskās plūsmas: jauna partija; mērījums; atpakaļdatums; vairākas darbības; darbība ar agrāku mērījumu; kļūdas labošana/dzēšana; DH2; darba konflikts; bezsaistes saglabāšana/atkārtota nosūtīšana; daļēja filtrācija; CIP; BeerSmith dublikāts; PDF.
4. Ja vajadzīga SQL migrācija, dokumentēt secību un savietojamību ar veco klientu; nelikt lietotājam atkārtoti minēt, kurš SQL jāpalaiž. Migrācijas sekmes un Netlify deploy pārbaudīt atsevišķi.
5. Pēc izlaišanas īsa pārbaude faktiskajā produkcijas versijā bez izdomātu mērījumu ievades lietotāja partijās. Ja piekļuves nav, skaidri norādīt nepārbaudīto daļu.
6. Goal pabeigts tikai tad, kad pieņemtie 0.–7. posmi ieviesti un attiecīgās pārbaudes dokumentētas. Plāna uzrakstīšana nav UI ieviešana.

Ieviešanas secība: 0 → 1 → 2 → 3 → 4 → 5 → 6 → 7. Sākumā pamats un datu ievade, tad ātrā darba plūsma, pēc tam analīze un izvade.
