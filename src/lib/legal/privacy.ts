import type { LegalDocs } from "@/lib/legal/types";

/**
 * Privacy Policy (approved for launch 2026-12-02; to be reviewed again once
 * the platform is complete). It describes what the code does today: keep it in
 * step when what we collect, who we share it with, or where it is stored changes.
 * English prevails over the translations.
 */
export const PRIVACY: LegalDocs = {
  en: {
    title: "Privacy Policy",
    updatedLabel: "Last updated",
    intro: [
      "This Policy explains what personal information {brand} collects, why, who can see it, and the choices you have. It applies to the website and the installed app. We handle personal data in line with Kenya's Data Protection Act, 2019.",
      "If a translation differs from the English text, the English text applies.",
    ],
    sections: [
      {
        heading: "1. Who we are",
        body: [
          "{brand} runs the Platform and decides how its data is used. For anything about your data, write to {email}.",
        ],
      },
      {
        heading: "2. What we collect",
        body: [
          [
            "Account details: name, email, mobile and WhatsApp numbers, role, user code, language and notification settings. Your password is stored only as a one-way hash.",
            "National ID number, if you give it: stored encrypted and never shown to other users.",
            "Home and tenancy records: applications, leases, invoices, payments and receipts, move requests, complaints, maintenance tasks, and the photos and documents added to them.",
            "Visits: the home and time booked, your note to the host, who hosted, the outcome and any reservation.",
            "Messages and announcements sent through the Platform.",
            "Broker details: agency, licence number, payout details, mandate letters and the listings you market.",
            "Homes you favourite and recently viewed homes, so we can show them again.",
            "Enquiries about a home for sale or a broker's listing: the name, phone number, email and message you send.",
            "Homes for sale: the details, photos and price an owner lists, the final sale price when it is sold, and the broker's commission on it.",
            "Security records: the IP address and browser details of sensitive actions in the audit history, and short-lived request counters used to stop abuse.",
          ],
          "Homes you save while signed out stay on your device only.",
        ],
      },
      {
        heading: "3. How we use it",
        body: [
          [
            "to run the Platform: sign-in, listings, applications, visits, leases, invoices, payments, maintenance and messages;",
            "to send the notifications you choose, in your language;",
            "to keep accounts and payments safe, prevent fraud and investigate problems;",
            "to check listings automatically before they go live: their text, and a digital fingerprint of each photo, are compared with other homes on the Platform, and anything that needs a closer look goes to our team;",
            "to keep a record of who changed what, so mistakes and disputes can be settled;",
            "to send marketing emails, only if you turn them on;",
            "to meet legal, tax and accounting duties.",
          ],
          "We do not sell personal data, and we do not use it for third-party advertising.",
        ],
      },
      {
        heading: "4. Who can see it",
        body: [
          "Each person sees only what their role needs:",
          [
            "a landlord and the team they give access to see the details of their own tenants, applicants and visitors;",
            "for a visit, the tenant and the host see each other's name and phone number;",
            "brokers see reference codes and the status of applications they brought, not the tenant's contact details;",
            "when you ask about a home for sale, its owner sees your details, and so does the broker selling it if you came through their link; when you ask about a broker's own listing, that broker sees them;",
            "platform administrators can see records to run the Platform, check listings and claims, and resolve disputes.",
          ],
        ],
      },
      {
        heading: "5. Service providers",
        body: [
          "We use trusted providers to run the Platform. They handle data only to provide their service to us:",
          [
            "Vercel (hosting) and MongoDB Atlas on Amazon Web Services (database);",
            "UploadThing (photo and document storage);",
            "our email provider, for account and notification emails;",
            "Africa's Talking, for text messages once they are switched on;",
            "Safaricom M-Pesa and Paystack, when a landlord accepts payments through them;",
            "an exchange-rate service, which receives no personal data.",
          ],
          "We may also share information when the law requires it, or to protect people from harm.",
        ],
      },
      {
        heading: "6. Where it is stored",
        body: [
          "The Platform's servers and database are in Tokyo, Japan, run by the providers above. Data is sent there over encrypted connections and protected by the providers' security and our access controls.",
        ],
      },
      {
        heading: "7. How long we keep it",
        body: [
          "We keep your account data while your account is open. Leases, payments, invoices and the audit history are kept after an account closes for as long as tax and other laws require. Deleted records first go to a recycle bin, from which they can be restored or removed for good. Request counters expire within minutes.",
        ],
      },
      {
        heading: "8. Security",
        body: [
          [
            "every connection is encrypted (HTTPS);",
            "passwords are hashed and ID numbers are encrypted;",
            "your sign-in is kept in a secure cookie that page scripts cannot read; changing your password signs out every other device;",
            "access is by role, sensitive changes are recorded, and repeated attempts are limited.",
          ],
          "No system is perfectly secure. If we learn of a breach that affects you, we will tell you and the Data Protection Commissioner as the law requires.",
        ],
      },
      {
        heading: "9. Your rights",
        body: [
          "Under Kenya's Data Protection Act you can:",
          [
            "be told how your data is used;",
            "get a copy of your data;",
            "have wrong data corrected;",
            "have data deleted where we no longer need to keep it;",
            "object to some uses, and turn marketing emails off at any time;",
            "receive your data in a portable form.",
          ],
          "Write to {email}. We reply within one business day and act on requests within the time the law allows. You can also complain to the Office of the Data Protection Commissioner.",
        ],
      },
      {
        heading: "10. Cookies and storage on your device",
        body: [
          [
            "ch-session keeps you signed in (7 days on the website, 30 days in the installed app);",
            "ch-lang remembers your language;",
            "your device also stores your theme, homes you saved while signed out, and whether you closed the install prompt.",
          ],
          "We use no advertising or third-party tracking cookies.",
        ],
      },
      {
        heading: "11. Children",
        body: [
          "The Platform is for adults. We do not knowingly collect data from anyone under 18.",
        ],
      },
      {
        heading: "12. Changes and contact",
        body: [
          "When this Policy changes, we update the date above and tell you about important changes in the app or by email. Questions or requests: {email}.",
        ],
      },
    ],
  },
  sw: {
    title: "Sera ya Faragha",
    updatedLabel: "Ilisasishwa mwisho",
    intro: [
      "Sera hii inaeleza taarifa binafsi ambazo {brand} hukusanya, kwa nini, nani anaweza kuziona, na chaguo ulizonazo. Inahusu tovuti na programu iliyosakinishwa. Tunashughulikia data binafsi kwa mujibu wa Sheria ya Kulinda Data ya Kenya, 2019.",
      "Tafsiri ikitofautiana na maandishi ya Kiingereza, maandishi ya Kiingereza ndiyo yanayotumika.",
    ],
    sections: [
      {
        heading: "1. Sisi ni nani",
        body: [
          "{brand} huendesha jukwaa na huamua jinsi data yake inavyotumika. Kwa jambo lolote kuhusu data yako, tuandikie kupitia {email}.",
        ],
      },
      {
        heading: "2. Tunachokusanya",
        body: [
          [
            "Maelezo ya akaunti: jina, barua pepe, namba za simu na WhatsApp, jukumu, msimbo wa mtumiaji, lugha na mipangilio ya arifa. Nenosiri lako huhifadhiwa tu likiwa limefichwa kwa njia isiyoweza kurudishwa.",
            "Namba ya kitambulisho cha taifa, ukiitoa: huhifadhiwa ikiwa imesimbwa na haionyeshwi kwa watumiaji wengine.",
            "Kumbukumbu za nyumba na upangaji: maombi, mikataba, ankara, malipo na risiti, maombi ya kuhama, malalamiko, kazi za matengenezo, na picha na nyaraka zilizoongezwa kwake.",
            "Ziara: nyumba na muda uliopangwa, ujumbe wako kwa mwenyeji, aliyekaribisha, matokeo na uhifadhi wowote.",
            "Ujumbe na matangazo yanayotumwa kupitia jukwaa.",
            "Maelezo ya madalali: wakala, namba ya leseni, maelezo ya malipo, barua za idhini na matangazo unayotangaza.",
            "Nyumba unazopenda na nyumba ulizotazama hivi karibuni, ili tuweze kuzionyesha tena.",
            "Maswali kuhusu nyumba inayouzwa au tangazo la dalali: jina, namba ya simu, barua pepe na ujumbe unaotuma.",
            "Nyumba zinazouzwa: maelezo, picha na bei anayoweka mmiliki, bei ya mwisho ya mauzo ikiuzwa, na kamisheni ya dalali juu yake.",
            "Kumbukumbu za usalama: anwani ya IP na maelezo ya kivinjari kwa vitendo nyeti katika historia ya ukaguzi, na vihesabu vya muda mfupi vinavyotumika kuzuia matumizi mabaya.",
          ],
          "Nyumba unazohifadhi ukiwa hujaingia hubaki kwenye kifaa chako pekee.",
        ],
      },
      {
        heading: "3. Jinsi tunavyozitumia",
        body: [
          [
            "kuendesha jukwaa: kuingia, matangazo, maombi, ziara, mikataba, ankara, malipo, matengenezo na ujumbe;",
            "kutuma arifa unazochagua, kwa lugha yako;",
            "kulinda akaunti na malipo, kuzuia udanganyifu na kuchunguza matatizo;",
            "kukagua matangazo kiotomatiki kabla hayajaonekana: maandishi yake, na alama ya kidijitali ya kila picha, hulinganishwa na nyumba nyingine kwenye jukwaa, na chochote kinachohitaji kuangaliwa zaidi hupelekwa kwa timu yetu;",
            "kuweka kumbukumbu ya nani alibadilisha nini, ili makosa na mizozo yaweze kutatuliwa;",
            "kutuma barua pepe za matangazo, tu ukiziwasha;",
            "kutimiza wajibu wa kisheria, kodi na uhasibu.",
          ],
          "Hatuuzi data binafsi, na hatuitumii kwa matangazo ya watu wengine.",
        ],
      },
      {
        heading: "4. Nani anaweza kuziona",
        body: [
          "Kila mtu huona tu kile ambacho jukumu lake linahitaji:",
          [
            "mwenye nyumba na timu anayoipa ruhusa huona maelezo ya wapangaji, waombaji na wageni wake;",
            "kwa ziara, mpangaji na mwenyeji huona jina na namba ya simu ya mwenzake;",
            "madalali huona misimbo ya marejeleo na hali ya maombi waliyoleta, si maelezo ya mawasiliano ya mpangaji;",
            "unapouliza kuhusu nyumba inayouzwa, mmiliki wake huona maelezo yako, na pia dalali anayeiuza ikiwa ulikuja kupitia kiungo chake; unapouliza kuhusu tangazo la dalali mwenyewe, dalali huyo huyaona;",
            "wasimamizi wa jukwaa wanaweza kuona kumbukumbu ili kuendesha jukwaa, kukagua matangazo na madai, na kutatua mizozo.",
          ],
        ],
      },
      {
        heading: "5. Watoa huduma",
        body: [
          "Tunatumia watoa huduma wanaoaminika kuendesha jukwaa. Wanashughulikia data tu ili kutupa huduma yao:",
          [
            "Vercel (uhifadhi wa tovuti) na MongoDB Atlas kwenye Amazon Web Services (hifadhidata);",
            "UploadThing (uhifadhi wa picha na nyaraka);",
            "mtoa huduma wetu wa barua pepe, kwa barua pepe za akaunti na arifa;",
            "Africa's Talking, kwa ujumbe mfupi utakapowashwa;",
            "Safaricom M-Pesa na Paystack, mwenye nyumba anapopokea malipo kupitia kwao;",
            "huduma ya viwango vya kubadilisha fedha, ambayo haipokei data binafsi.",
          ],
          "Tunaweza pia kushiriki taarifa sheria inapotaka, au ili kulinda watu dhidi ya madhara.",
        ],
      },
      {
        heading: "6. Zinapohifadhiwa",
        body: [
          "Seva na hifadhidata ya jukwaa ziko Tokyo, Japani, zikiendeshwa na watoa huduma walio juu. Data hutumwa huko kupitia miunganisho iliyosimbwa na hulindwa na usalama wa watoa huduma na udhibiti wetu wa ufikiaji.",
        ],
      },
      {
        heading: "7. Tunazihifadhi kwa muda gani",
        body: [
          "Tunahifadhi data ya akaunti yako wakati akaunti yako iko wazi. Mikataba, malipo, ankara na historia ya ukaguzi huhifadhiwa baada ya akaunti kufungwa kwa muda ambao sheria za kodi na nyinginezo zinataka. Kumbukumbu zilizofutwa huenda kwanza kwenye pipa la taka, ambapo zinaweza kurejeshwa au kuondolewa kabisa. Vihesabu vya maombi huisha ndani ya dakika chache.",
        ],
      },
      {
        heading: "8. Usalama",
        body: [
          [
            "kila muunganisho umesimbwa (HTTPS);",
            "manenosiri yamefichwa na namba za vitambulisho zimesimbwa;",
            "kuingia kwako huhifadhiwa kwenye kidakuzi salama ambacho programu za ukurasa haziwezi kusoma; kubadilisha nenosiri huondoa kila kifaa kingine;",
            "ufikiaji ni kwa jukumu, mabadiliko nyeti hurekodiwa, na majaribio yanayorudiwa huzuiliwa.",
          ],
          "Hakuna mfumo ulio salama kikamilifu. Tukigundua uvunjaji unaokuhusu, tutakujulisha wewe na Kamishna wa Kulinda Data kama sheria inavyotaka.",
        ],
      },
      {
        heading: "9. Haki zako",
        body: [
          "Chini ya Sheria ya Kulinda Data ya Kenya unaweza:",
          [
            "kuelezwa jinsi data yako inavyotumika;",
            "kupata nakala ya data yako;",
            "kurekebishiwa data isiyo sahihi;",
            "kufutiwa data pale ambapo hatuhitaji tena kuihifadhi;",
            "kupinga baadhi ya matumizi, na kuzima barua pepe za matangazo wakati wowote;",
            "kupokea data yako katika muundo unaoweza kuhamishwa.",
          ],
          "Tuandikie kupitia {email}. Tunajibu ndani ya siku moja ya kazi na kushughulikia maombi ndani ya muda ambao sheria inaruhusu. Unaweza pia kuwasilisha malalamiko kwa Ofisi ya Kamishna wa Kulinda Data.",
        ],
      },
      {
        heading: "10. Vidakuzi na hifadhi kwenye kifaa chako",
        body: [
          [
            "ch-session hukuweka ukiwa umeingia (siku 7 kwenye tovuti, siku 30 kwenye programu iliyosakinishwa);",
            "ch-lang hukumbuka lugha yako;",
            "kifaa chako pia huhifadhi mandhari yako, nyumba ulizohifadhi ukiwa hujaingia, na kama ulifunga ujumbe wa kusakinisha.",
          ],
          "Hatutumii vidakuzi vya matangazo wala vya kufuatilia vya watu wengine.",
        ],
      },
      {
        heading: "11. Watoto",
        body: [
          "Jukwaa ni la watu wazima. Hatukusanyi kwa kujua data ya mtu yeyote aliye chini ya miaka 18.",
        ],
      },
      {
        heading: "12. Mabadiliko na mawasiliano",
        body: [
          "Sera hii inapobadilika, tunasasisha tarehe iliyo juu na kukujulisha kuhusu mabadiliko muhimu ndani ya programu au kwa barua pepe. Maswali au maombi: {email}.",
        ],
      },
    ],
  },
  so: {
    title: "Siyaasadda Asturnaanta",
    updatedLabel: "Markii ugu dambeysay la cusbooneysiiyay",
    intro: [
      "Siyaasaddani waxay sharraxaysaa xogta shakhsiga ah ee {brand} ururiso, sababta, cidda arki karta, iyo doorashooyinka aad leedahay. Waxay khusaysaa bogga internetka iyo barnaamijka la rakibay. Xogta shakhsiga waxaan u maareynaa si waafaqsan Sharciga Ilaalinta Xogta ee Kenya, 2019.",
      "Haddii tarjumaaddu ka duwanaato qoraalka Ingiriisiga, qoraalka Ingiriisiga ayaa la raacayaa.",
    ],
    sections: [
      {
        heading: "1. Cidda aan nahay",
        body: [
          "{brand} ayaa wada madasha oo go'aamisa sida xogteeda loo isticmaalo. Wax kasta oo ku saabsan xogtaada, noogu soo qor {email}.",
        ],
      },
      {
        heading: "2. Waxa aan ururinno",
        body: [
          [
            "Xogta akoonka: magaca, iimaylka, lambarada taleefanka iyo WhatsApp, doorka, koodka isticmaalaha, luqadda iyo dejinta ogeysiisyada. Furahaaga sirta waxaa loo kaydiyaa oo keliya qaab aan dib loo furi karin.",
            "Lambarka aqoonsiga qaran, haddii aad bixiso: waxaa loo kaydiyaa si sir ah lamana tuso isticmaalayaasha kale.",
            "Diiwaannada guriga iyo kirada: codsiyada, heshiisyada, qaansheegyada, lacag bixinta iyo rasiidhada, codsiyada guurka, cabashooyinka, hawlaha dayactirka, iyo sawirrada iyo dukumentiyada lagu daray.",
            "Booqashooyinka: guriga iyo waqtiga la qorsheeyay, qoraalkaaga martigeliyaha, cidda martigelisay, natiijada iyo haynta qolka haddii ay jirto.",
            "Fariimaha iyo ogeysiisyada lagu diro madasha.",
            "Xogta dilaaliinta: hay'adda, lambarka ruqsadda, faahfaahinta lacag-bixinta, warqadaha wakaaladda iyo liisaska aad suuq-geyso.",
            "Guryaha aad jeceshahay iyo guryaha aad dhowaan eegtay, si aan mar kale kuugu tusno.",
            "Su'aalaha ku saabsan guri iib ah ama liiska dilaalka: magaca, lambarka taleefanka, iimaylka iyo fariinta aad dirto.",
            "Guryaha iibka ah: faahfaahinta, sawirrada iyo qiimaha uu milkiiluhu soo bandhigo, qiimaha ugu dambeeya marka la iibiyo, iyo komishanka dilaalka.",
            "Diiwaannada ammaanka: cinwaanka IP-ga iyo faahfaahinta biraawsarka ee ficillada xasaasiga ah ee taariikhda hubinta, iyo tiriyeyaal muddo gaaban ah oo loo isticmaalo joojinta xadgudubka.",
          ],
          "Guryaha aad kaydiso adigoon gelin waxay ku jiraan qalabkaaga oo keliya.",
        ],
      },
      {
        heading: "3. Sida aan u isticmaalno",
        body: [
          [
            "si aan u wadno madasha: galitaanka, liisaska, codsiyada, booqashooyinka, heshiisyada, qaansheegyada, lacag bixinta, dayactirka iyo fariimaha;",
            "si aan kuugu dirno ogeysiisyada aad doorato, luqaddaada;",
            "si aan u ilaalino akoonnada iyo lacag bixinta, uga hortagno khiyaanada oo u baarno dhibaatooyinka;",
            "si aan liisaska si toos ah u hubinno ka hor inta aysan soo bixin: qoraalkooda, iyo calaamad dhijitaal ah oo sawir kasta, ayaa la barbardhigaa guryaha kale ee madasha, wixii u baahan eegis dheeraad ahna waxaa loo diraa kooxdayada;",
            "si aan u hayno diiwaanka cidda wax beddeshay, si khaladaadka iyo khilaafaadka loo xalliyo;",
            "si aan kuugu dirno iimaylada suuq-geynta, oo keliya haddii aad shiddo;",
            "si aan u gudanno waajibaadka sharciga, canshuurta iyo xisaabaadka.",
          ],
          "Ma iibinno xogta shakhsiga, mana u isticmaalno xayeysiisyada dhinac saddexaad.",
        ],
      },
      {
        heading: "4. Cidda arki karta",
        body: [
          "Qof kastaa wuxuu arkaa oo keliya waxa doorkiisu u baahan yahay:",
          [
            "milkiilaha iyo kooxda uu ogolaanshaha siiyo waxay arkaan xogta kiraystayaashiisa, codsadayaashiisa iyo booqdayaashiisa;",
            "booqashada, kiraystaha iyo martigeliyaha midkastaa wuxuu arkaa magaca iyo lambarka taleefanka midka kale;",
            "dilaaliintu waxay arkaan koodhadhka tixraaca iyo xaaladda codsiyada ay keeneen, ma arkaan xogta xiriirka kiraystaha;",
            "markaad wax ka weydiiso guri iib ah, milkiilihiisu wuxuu arkaa xogtaada, sidoo kale dilaalka iibinaya haddii aad ka timid linkigiisa; markaad wax ka weydiiso liiska dilaalka laftiisa, dilaalkaas ayaa arka;",
            "maamulayaasha madashu waxay arki karaan diiwaannada si ay u wadaan madasha, u hubiyaan liisaska iyo sheegashooyinka, oo u xalliyaan khilaafaadka.",
          ],
        ],
      },
      {
        heading: "5. Bixiyayaasha adeegga",
        body: [
          "Waxaan isticmaalnaa bixiyayaal la isku halleyn karo si aan u wadno madasha. Waxay xogta u maareeyaan oo keliya si ay adeeggooda noo siiyaan:",
          [
            "Vercel (martigelinta) iyo MongoDB Atlas oo ku yaal Amazon Web Services (kaydka xogta);",
            "UploadThing (kaydinta sawirrada iyo dukumentiyada);",
            "bixiyahayaga iimaylka, iimaylada akoonka iyo ogeysiisyada;",
            "Africa's Talking, fariimaha qoraalka marka la shido;",
            "Safaricom M-Pesa iyo Paystack, marka milkiiluhu lacagaha ku aqbalo;",
            "adeeg sicirka lacagaha, oo aan helin wax xog shakhsi ah.",
          ],
          "Waxaan sidoo kale wadaagi karnaa xog marka sharcigu dalbado, ama si aan dadka uga ilaalino waxyeello.",
        ],
      },
      {
        heading: "6. Halka lagu kaydiyo",
        body: [
          "Server-yada iyo kaydka xogta madasha waxay ku yaalaan Tokyo, Japan, waxaana wada bixiyayaasha kor ku xusan. Xogta waxaa loo diraa xiriirro sir ah waxaana ilaaliya ammaanka bixiyayaasha iyo xakamaynta ogolaanshaha ee annaga.",
        ],
      },
      {
        heading: "7. Inta aan hayno",
        body: [
          "Xogta akoonkaaga waxaan haynaa inta akoonkaagu furan yahay. Heshiisyada, lacag bixinta, qaansheegyada iyo taariikhda hubinta waa la hayaa kadib marka akoon la xiro inta ay dalbadaan sharciyada canshuurta iyo kuwa kale. Diiwaannada la tirtiro marka hore waxay galaan qashinka, halkaas oo laga soo celin karo ama si joogto ah looga saari karo. Tiriyeyaasha codsiyada waxay dhacaan dhowr daqiiqo gudahood.",
        ],
      },
      {
        heading: "8. Ammaanka",
        body: [
          [
            "xiriir kasta waa la sireeyay (HTTPS);",
            "furayaasha sirta waa la qariyay, lambarada aqoonsigana waa la sireeyay;",
            "galitaankaaga waxaa lagu hayaa cookie ammaan ah oo qoraallada bogga aysan akhrin karin; beddelka furaha sirta wuxuu ka saaraa qalab kasta oo kale;",
            "ogolaanshuhu waa door ku saleysan, isbeddelada xasaasiga ah waa la diiwaangeliyaa, isku dayada soo noqnoqdana waa la xaddidaa.",
          ],
          "Ma jiro nidaam si buuxda u ammaan ah. Haddii aan ogaanno jebin xog oo adiga ku saameysa, waxaan u sheegi doonnaa adiga iyo Guddoomiyaha Ilaalinta Xogta sida sharcigu dalbado.",
        ],
      },
      {
        heading: "9. Xuquuqdaada",
        body: [
          "Sida uu dhigayo Sharciga Ilaalinta Xogta ee Kenya waxaad xaq u leedahay:",
          [
            "in laguu sheego sida xogtaada loo isticmaalo;",
            "inaad hesho nuqul xogtaada ah;",
            "in xogta khaldan laguu saxo;",
            "in xogta la tirtiro marka aynaan u baahnayn inaan hayno;",
            "inaad diiddo isticmaalka qaarkood, oo aad damiso iimaylada suuq-geynta waqti kasta;",
            "inaad xogtaada ku hesho qaab la wareejin karo.",
          ],
          "Noogu soo qor {email}. Waxaan kaaga jawaabnaa hal maalin shaqo gudaheed waxaanan fulinnaa codsiyada muddada sharcigu oggol yahay. Waxaad sidoo kale cabasho u gudbin kartaa Xafiiska Guddoomiyaha Ilaalinta Xogta.",
        ],
      },
      {
        heading: "10. Cookies iyo kaydinta qalabkaaga",
        body: [
          [
            "ch-session wuxuu kaa dhigaa mid galay (7 maalmood bogga internetka, 30 maalmood barnaamijka la rakibay);",
            "ch-lang wuxuu xasuustaa luqaddaada;",
            "qalabkaagu wuxuu sidoo kale kaydiyaa muuqaalka aad doorato, guryaha aad kaydisay adigoon gelin, iyo haddii aad xirtay fariinta rakibidda.",
          ],
          "Ma isticmaalno cookies xayeysiis ama raadraac dhinac saddexaad.",
        ],
      },
      {
        heading: "11. Carruurta",
        body: [
          "Madashu waxay u gaar tahay dadka waaweyn. Si ogaal ah xog kama ururinno qof ka yar 18 sano.",
        ],
      },
      {
        heading: "12. Isbeddelada iyo xiriirka",
        body: [
          "Marka siyaasaddani isbeddesho, waxaan cusbooneysiinnaa taariikhda sare waxaanan kuugu sheegnaa isbeddelada muhiimka ah barnaamijka ama iimayl. Su'aalo ama codsiyo: {email}.",
        ],
      },
    ],
  },
};
