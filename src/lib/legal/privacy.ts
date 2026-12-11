import type { LegalDocs } from "@/lib/legal/types";

/**
 * Privacy Policy (approved for launch 2026-12-02; developer sales and identity checks added 2026-12-10; to be reviewed again once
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
            "National ID or passport number, if you give it in Identity & verification (owners, property managers, developers and brokers give it to be verified): stored encrypted and never shown to other users.",
            "Owner, property manager and developer accounts: the verification documents you upload (such as ID, title deed, business registration or EARB licence), checked before your listings go public.",
            "Invoice details an owner or manager adds (business name, contact details, KRA PIN and logo), printed on the invoices and receipts their tenants get.",
            "Home and tenancy records: applications, leases, rent changes and renewals, invoices (with late fees and water readings), payments and receipts, deposits with any deductions, photos and disputes, move requests, complaints, maintenance tasks, and the photos and documents added to them.",
            "Visits: the home and time booked, your note to the host, who hosted, the outcome and any reservation.",
            "Messages and announcements sent through the Platform.",
            "Broker details: agency, licence number, payout details, mandate letters and the listings you market.",
            "Homes you favourite and recently viewed homes, so we can show them again.",
            "Enquiries about a home for sale or a broker's listing: the name, phone number, email and message you send.",
            "Homes for sale: the details, photos and price an owner lists, the final sale price when it is sold, and the broker's commission on it.",
            "Buying from a developer: when you ask about a developer's project, visit their office, book a home or buy one, the developer's sales team records your name, phone, email, what you are looking for, notes of their calls and meetings, your documents (such as ID, KRA PIN and signed letters), your payment plan, payments and receipts, handover and any defects, and whether you agreed to receive their offers.",
            "Identity check, only when you or a developer starts one: Didit checks a photo of your ID and a selfie. We keep only the result, the document type and country, the last 4 characters of its number, and a one-way fingerprint of the number (to spot one document used on two accounts). Your country is taken from that ID once you are verified (until then, from your mobile number); the country you connect from when a check starts is kept only as a warning sign for our team.",
            "Two-step sign-in, if you turn it on: an encrypted key for your authenticator app and one-way hashes of your recovery codes.",
            "Security records: the IP address and browser details of sensitive actions in the audit history, and short-lived request counters used to stop abuse. So we can tell you about sign-ins from a new device, we keep a one-way hash of a random code for each device you sign in on (the last 20).",
          ],
          "Homes you save while signed out stay on your device only.",
        ],
      },
      {
        heading: "3. How we use it",
        body: [
          [
            "to run the Platform: sign-in, listings, applications, visits, leases, invoices, payments, maintenance and messages;",
            "to make invoices and receipts, email them as PDF files, and send rent reminders;",
            "to send the notifications you choose, in your language;",
            "to check owner accounts and keep accounts and payments safe, prevent fraud and investigate problems;",
            "to check listings automatically before they go live: their text, and a digital fingerprint of each photo, are compared with other homes on the Platform, and anything that needs a closer look goes to our team;",
            "to keep a record of who changed what, so mistakes and disputes can be settled;",
            "to run developers' sales: enquiries, site visits, bookings, payment plans, receipts, reminders and demand notes, documents, commission and handover;",
            "to check identity when you, or a developer you are buying from, ask for it;",
            "to send a developer's offers by email or text only to people who agreed to them; every message has a link to stop them;",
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
            "a landlord, a property manager they appoint, and the team they give access to see the details of their own tenants, applicants and visitors;",
            "tenants see the business name, contact details and logo their landlord or manager put on invoices;",
            "for a visit, the tenant and the host see each other's name and phone number;",
            "brokers see reference codes and the status of applications they brought, not the tenant's contact details;",
            "when you ask about a home for sale, its owner sees your details, and so does the broker selling it if you came through their link; when you ask about a broker's own listing, that broker sees them;",
            "a developer, and the sales staff and brokers they allow, see the enquiries, clients and buyers of their own projects; a broker sees only the enquiries and buyers they brought; developers never see each other's records;",
            "a buyer sees their own purchase (payments, documents and handover) after entering the buyer code from their offer letter;",
            "platform administrators can see records to run the Platform, check owners, listings and claims, and resolve disputes.",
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
            "Didit, for identity checks (a photo of your ID and a selfie), only when a check is started;",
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
          "We keep your account data while your account is open. Leases, payments, invoices and the audit history are kept after an account closes for as long as tax and other laws require. A tenant record is kept for 7 years after the tenant leaves, then the name and contact details on it are removed (amounts and dates stay for the owner's books). An account you created that never confirmed its email and holds no data is removed after 30 days, after a reminder. Deleted records first go to a recycle bin, from which they can be restored or removed for good. Request counters expire within minutes.",
        ],
      },
      {
        heading: "8. Security",
        body: [
          [
            "every connection is encrypted (HTTPS);",
            "passwords are hashed, and ID numbers and authenticator keys are encrypted;",
            "you can turn on two-step sign-in (a code from an authenticator app after your password);",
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
            "ch-device recognises this device when you sign in, so we can warn you about new ones;",
            "ch-lang remembers your language;",
            "ch-currency remembers the currency you see prices in;",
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
            "Maelezo ya akaunti: jina, barua pepe, nambari za simu na WhatsApp, jukumu, msimbo wa mtumiaji, lugha na mipangilio ya arifa. Nenosiri lako huhifadhiwa tu kama heshi ya njia moja.",
            "Nambari ya kitambulisho cha taifa au pasipoti, ukiitoa kwenye Utambulisho na uthibitishaji (wamiliki, wasimamizi wa mali, wasanidi na madalali huitoa ili kuthibitishwa): huhifadhiwa kwa usimbaji fiche na haionyeshwi kwa watumiaji wengine.",
            "Akaunti za wamiliki, wasimamizi wa mali na wasanidi: nyaraka za uthibitisho unazopakia (kama kitambulisho, hati miliki, usajili wa biashara au leseni ya EARB), hukaguliwa kabla matangazo yako hayajaonekana kwa umma.",
            "Maelezo ya ankara anayoongeza mmiliki au msimamizi (jina la biashara, mawasiliano, KRA PIN na nembo), huchapishwa kwenye ankara na risiti wanazopata wapangaji wao.",
            "Kumbukumbu za nyumba na upangaji: maombi, mikataba, mabadiliko na uhuishaji wa kodi, ankara (pamoja na faini za kuchelewa na usomaji wa maji), malipo na risiti, amana pamoja na makato, picha na pingamizi, maombi ya kuhama, malalamiko, kazi za matengenezo, na picha na nyaraka zilizoongezwa kwake.",
            "Ziara: nyumba na muda uliopangwa, ujumbe wako kwa mwenyeji, aliyekaribisha, matokeo na uhifadhi wowote.",
            "Ujumbe na matangazo yanayotumwa kupitia jukwaa.",
            "Maelezo ya dalali: wakala, nambari ya leseni, maelezo ya malipo, barua za mamlaka na matangazo unayoyatangaza.",
            "Nyumba unazopenda na nyumba ulizoangalia hivi karibuni, ili tuweze kukuonyesha tena.",
            "Maswali kuhusu nyumba inayouzwa au tangazo la dalali: jina, nambari ya simu, barua pepe na ujumbe unaotuma.",
            "Nyumba zinazouzwa: maelezo, picha na bei anayotangaza mmiliki, bei ya mwisho ya mauzo inapouzwa, na kamisheni ya dalali juu yake.",
            "Kununua kutoka kwa mjenzi: unapouliza kuhusu mradi wa mjenzi, kutembelea ofisi yake, kuhifadhi nyumba au kuinunua, timu ya mauzo ya mjenzi hurekodi jina lako, simu, barua pepe, unachotafuta, maelezo ya simu na mikutano yao, hati zako (kama kitambulisho, KRA PIN na barua zilizosainiwa), mpango wako wa malipo, malipo na risiti, makabidhiano na kasoro zozote, na kama ulikubali kupokea ofa zao.",
            "Ukaguzi wa utambulisho, pale tu wewe au mjenzi anapouanzisha: Didit hukagua picha ya kitambulisho chako na selfie. Tunahifadhi matokeo tu, aina na nchi ya hati, herufi 4 za mwisho za nambari yake, na alama ya njia moja ya nambari hiyo (ili kugundua hati moja inayotumika kwenye akaunti mbili). Nchi yako huchukuliwa kutoka kitambulisho hicho ukishathibitishwa (hadi hapo, kutoka nambari yako ya simu); nchi unayounganisha kutoka wakati ukaguzi unaanza huhifadhiwa tu kama ishara ya tahadhari kwa timu yetu.",
            "Kuingia kwa hatua mbili, ukikuwasha: ufunguo uliosimbwa wa programu yako ya uthibitishaji na heshi za njia moja za nambari zako za kurejesha.",
            "Kumbukumbu za usalama: anwani ya IP na maelezo ya kivinjari ya vitendo nyeti katika historia ya ukaguzi, na vihesabu vya muda mfupi vya maombi vinavyotumika kuzuia matumizi mabaya. Ili kukujulisha kuhusu kuingia kutoka kifaa kipya, tunahifadhi heshi ya njia moja ya msimbo wa nasibu wa kila kifaa unachoingia nacho (20 vya mwisho).",
          ],
          "Nyumba unazohifadhi ukiwa hujaingia hubaki kwenye kifaa chako pekee.",
        ],
      },
      {
        heading: "3. Jinsi tunavyozitumia",
        body: [
          [
            "kuendesha jukwaa: kuingia, matangazo, maombi, ziara, mikataba, ankara, malipo, matengenezo na ujumbe;",
            "kutengeneza ankara na risiti, kuzituma kwa barua pepe kama faili za PDF, na kutuma vikumbusho vya kodi;",
            "kutuma arifa unazochagua, kwa lugha yako;",
            "kukagua akaunti za wamiliki na kuweka akaunti na malipo salama, kuzuia ulaghai na kuchunguza matatizo;",
            "kukagua matangazo kiotomatiki kabla hayajaonekana: maandishi yake, na alama ya kidijitali ya kila picha, hulinganishwa na nyumba nyingine kwenye jukwaa, na chochote kinachohitaji kuangaliwa zaidi huenda kwa timu yetu;",
            "kuweka kumbukumbu ya nani alibadilisha nini, ili makosa na mizozo yaweze kutatuliwa;",
            "kuendesha mauzo ya wajenzi: maulizo, ziara za eneo, uhifadhi, mipango ya malipo, risiti, vikumbusho na barua za madai, hati, kamisheni na makabidhiano;",
            "kukagua utambulisho unapouomba wewe, au mjenzi unayenunua kutoka kwake;",
            "kutuma ofa za mjenzi kwa barua pepe au ujumbe mfupi kwa watu waliokubali tu; kila ujumbe una kiungo cha kuzisimamisha;",
            "kutuma barua pepe za matangazo, ukiziwasha tu;",
            "kutimiza wajibu wa kisheria, wa kodi na wa uhasibu.",
          ],
          "Hatuuzi data binafsi, na hatuitumii kwa matangazo ya watu wengine.",
        ],
      },
      {
        heading: "4. Nani anaweza kuziona",
        body: [
          "Kila mtu huona tu kile ambacho jukumu lake linahitaji:",
          [
            "mwenye nyumba, msimamizi wa mali anayemteua, na timu anayoipa ruhusa huona maelezo ya wapangaji, waombaji na wageni wao wenyewe;",
            "wapangaji huona jina la biashara, mawasiliano na nembo ambayo mwenye nyumba au msimamizi wao ameweka kwenye ankara;",
            "kwa ziara, mpangaji na mwenyeji huona jina na nambari ya simu ya mwenzake;",
            "madalali huona misimbo ya marejeleo na hali ya maombi waliyoleta, si mawasiliano ya mpangaji;",
            "unapouliza kuhusu nyumba inayouzwa, mmiliki wake huona maelezo yako, na pia dalali anayeiuza ikiwa ulikuja kupitia kiungo chake; unapouliza kuhusu tangazo la dalali mwenyewe, dalali huyo huyaona;",
            "mjenzi, pamoja na wafanyakazi wa mauzo na madalali anaowaruhusu, huona maulizo, wateja na wanunuzi wa miradi yake mwenyewe; dalali huona maulizo na wanunuzi aliowaleta tu; wajenzi hawaoni kumbukumbu za wenzao kamwe;",
            "mnunuzi huona ununuzi wake mwenyewe (malipo, hati na makabidhiano) baada ya kuweka msimbo wa mnunuzi kutoka barua yake ya ofa;",
            "wasimamizi wa jukwaa wanaweza kuona kumbukumbu ili kuendesha jukwaa, kukagua wamiliki, matangazo na madai, na kutatua mizozo.",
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
            "Didit, kwa ukaguzi wa utambulisho (picha ya kitambulisho chako na selfie), pale tu ukaguzi unapoanzishwa;",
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
          "Tunahifadhi data ya akaunti yako wakati akaunti yako iko wazi. Mikataba, malipo, ankara na historia ya ukaguzi huhifadhiwa baada ya akaunti kufungwa kwa muda ambao sheria za kodi na nyinginezo zinataka. Kumbukumbu ya mpangaji huhifadhiwa kwa miaka 7 baada ya mpangaji kuondoka, kisha jina na mawasiliano yaliyomo huondolewa (kiasi na tarehe hubaki kwa vitabu vya mmiliki). Akaunti uliyofungua ambayo haikuwahi kuthibitisha barua pepe yake na haina data huondolewa baada ya siku 30, baada ya kikumbusho. Kumbukumbu zilizofutwa kwanza huenda kwenye pipa la kuchakata, ambapo zinaweza kurejeshwa au kuondolewa kabisa. Vihesabu vya maombi huisha ndani ya dakika chache.",
        ],
      },
      {
        heading: "8. Usalama",
        body: [
          [
            "kila muunganisho umesimbwa (HTTPS);",
            "manenosiri yamehashiwa, na nambari za kitambulisho na funguo za programu za uthibitishaji zimesimbwa;",
            "unaweza kuwasha kuingia kwa hatua mbili (nambari kutoka programu ya uthibitishaji baada ya nenosiri lako);",
            "kuingia kwako huhifadhiwa kwenye kidakuzi salama ambacho hati za ukurasa haziwezi kukisoma; kubadilisha nenosiri lako huondoa kila kifaa kingine;",
            "ufikiaji ni kwa jukumu, mabadiliko nyeti hurekodiwa, na majaribio yanayorudiwa yanadhibitiwa.",
          ],
          "Hakuna mfumo ulio salama kikamilifu. Tukijua kuhusu uvunjaji unaokuathiri, tutakuambia wewe na Kamishna wa Ulinzi wa Data kama sheria inavyotaka.",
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
            "ch-device hutambua kifaa hiki unapoingia, ili tuweze kukuonya kuhusu vifaa vipya;",
            "ch-lang hukumbuka lugha yako;",
            "ch-currency hukumbuka sarafu unayoonyeshwa bei;",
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
            "Faahfaahinta akoonka: magaca, iimaylka, lambarrada taleefanka iyo WhatsApp, doorka, koodhka isticmaalaha, luqadda iyo dejinta ogeysiisyada. Erayga sirta waxaa loo kaydiyaa oo keliya hash hal-dhinac ah.",
            "Lambarka aqoonsiga qaranka ama baasaboorka, haddii aad ku bixiso Aqoonsiga iyo xaqiijinta (milkiilayaasha, maamulayaasha hantida, horumariyayaasha iyo dilaaliinta ayaa bixiya si loo xaqiijiyo): waxaa loo kaydiyaa si sir ah weligiisna lama tuso isticmaalayaasha kale.",
            "Akoonnada milkiilayaasha, maamulayaasha hantida iyo horumariyayaasha: dukumentiyada xaqiijinta ee aad soo geliso (sida aqoonsi, warqadda lahaanshaha, diiwaangelinta ganacsiga ama shatiga EARB), waxaa la hubiyaa ka hor inta aan liisaskaagu dadweynaha u muuqan.",
            "Faahfaahinta qaansheegta ee milkiile ama maamule ku daro (magaca ganacsiga, xiriirka, KRA PIN iyo astaanta), waxaa lagu daabacaa qaansheegyada iyo rasiidyada kiraystayaashoodu helaan.",
            "Diiwaannada guriga iyo kirada: codsiyada, heshiisyada, beddelka iyo cusboonaysiinta kirada, qaansheegyada (oo ay la socdaan ganaaxyada daahitaanka iyo akhrisyada biyaha), lacag bixinnada iyo rasiidyada, dammaanadaha iyo goyntooda, sawirada iyo diidmooyinka, codsiyada guuritaanka, cabashooyinka, hawlaha dayactirka, iyo sawirada iyo dukumentiyada lagu daray.",
            "Booqashooyinka: guriga iyo waqtiga la ballansaday, qoraalkaaga martigeliyaha, cidda martigelisay, natiijada iyo haynta kasta.",
            "Fariimaha iyo ogeysiisyada lagu diro madasha.",
            "Faahfaahinta dilaalka: hay'adda, lambarka shatiga, faahfaahinta lacag bixinta, warqadaha awoodda iyo liisaska aad suuq geyso.",
            "Guryaha aad jeceshahay iyo guryaha aad dhowaan daawatay, si aan mar kale kuu tusno.",
            "Su'aalaha ku saabsan guri iib ah ama liiska dilaal: magaca, lambarka taleefanka, iimaylka iyo fariinta aad dirto.",
            "Guryaha iibka ah: faahfaahinta, sawirada iyo qiimaha milkiiluhu soo bandhigo, qiimaha iibka ugu dambeeya marka la iibiyo, iyo komishanka dilaalka.",
            "Ka iibsashada horumariye: markaad wax ka weydiiso mashruuc horumariye, booqato xafiiskiisa, dalbato guri ama iibsato, kooxda iibka horumariyuhu waxay diiwaangeliyaan magacaaga, taleefanka, iimaylka, waxa aad raadinayso, qoraallada wicitaannadooda iyo kulammadooda, dukumentiyadaada (sida aqoonsiga, KRA PIN iyo waraaqo la saxiixay), qorshahaaga lacag-bixinta, lacag-bixinnada iyo rasiidhyada, wareejinta iyo cillad kasta, iyo haddii aad ogolaatay inaad hesho dalabyadooda.",
            "Hubinta aqoonsiga, oo keliya marka adiga ama horumariye bilaabo: Didit wuxuu hubiyaa sawirka aqoonsigaaga iyo sawir naftaada ah. Waxaan kaydinnaa oo keliya natiijada, nooca iyo dalka dukumentiga, 4ta xaraf ee ugu dambeeya lambarkiisa, iyo faro hal-dhinac ah oo lambarka (si loo ogaado hal dukumenti oo laba akoon lagu isticmaalay). Dalkaaga waxaa laga qaataa aqoonsigaas marka lagu xaqiijiyo (ilaa markaas, lambarkaaga mobilka); dalka aad ka soo xiranto marka hubintu bilaabato waxaa loo hayaa oo keliya calaamad digniin ah oo kooxdayada.",
            "Gelitaanka laba-tallaabo, haddii aad shiddo: fure sir ah oo barnaamijkaaga xaqiijinta iyo hash hal-dhinac ah oo koodhadhkaaga soo celinta.",
            "Diiwaannada ammaanka: cinwaanka IP-ga iyo faahfaahinta biraawsarka ee ficillada xasaasiga ah taariikhda hubinta, iyo tiriyeyaal codsi oo muddo gaaban ah oo loo isticmaalo joojinta xadgudubka. Si aan kuugu sheegno gelitaanka qalab cusub, waxaan haynaa hash hal-dhinac ah oo koodh aan kala sooc lahayn oo qalab kasta oo aad ka gasho (20kii ugu dambeeyay).",
          ],
          "Guryaha aad kaydiso adigoo aan soo gelin waxay ku jiraan qalabkaaga oo keliya.",
        ],
      },
      {
        heading: "3. Sida aan u isticmaalno",
        body: [
          [
            "si aan u maamulno madasha: gelitaanka, liisaska, codsiyada, booqashooyinka, heshiisyada, qaansheegyada, lacag bixinnada, dayactirka iyo fariimaha;",
            "si aan u samayno qaansheegyo iyo rasiidyo, ugu dirno iimayl ahaan faylal PDF ah, una dirno xasuusin kiro;",
            "si aan u dirno ogeysiisyada aad doorato, luqaddaada;",
            "si aan u hubinno akoonnada milkiilayaasha oo ammaan u ilaalinno akoonnada iyo lacag bixinnada, uga hortagno khiyaanada oo baarno dhibaatooyinka;",
            "si aan si toos ah u hubinno liisaska ka hor inta aysan muuqan: qoraalkooda, iyo faraha dijitaalka ah ee sawir kasta, waxaa la barbar dhigaa guryaha kale ee madasha, wax kasta oo u baahan eegid dheeraad ahna waxay aadaan kooxdayada;",
            "si aan u hayno diiwaanka cidda wax beddeshay, si khaladaadka iyo khilaafaadka loo xalliyo;",
            "si aan u wadno iibka horumariyayaasha: su'aalaha, booqashooyinka goobta, dalabyada, qorshayaasha lacag-bixinta, rasiidhyada, xasuusinnada iyo waraaqaha dalab lacageed, dukumentiyada, komishanka iyo wareejinta;",
            "si aan u hubinno aqoonsiga marka adiga, ama horumariyaha aad ka iibsanayso, codsado;",
            "si aan dalabyada horumariyaha ugu dirno iimayl ama fariin qoraal oo keliya dadka ogolaaday; fariin kastaa waxay leedahay xiriir lagu joojiyo;",
            "si aan u dirno iimaylada suuq-geynta, oo keliya haddii aad shiddo;",
            "si aan u gudanno waajibaadka sharciga, canshuurta iyo xisaabaadka.",
          ],
          "Ma iibinno xog shakhsi ah, umana isticmaalno xayeysiis dhinac saddexaad.",
        ],
      },
      {
        heading: "4. Cidda arki karta",
        body: [
          "Qof walba wuxuu arkaa oo keliya waxa doorkiisu u baahan yahay:",
          [
            "milkiilaha, maamule hanti oo uu magacaabo, iyo kooxda uu oggolaansho siiyo waxay arkaan faahfaahinta kiraystayaashooda, codsadayaashooda iyo martidooda;",
            "kiraystayaashu waxay arkaan magaca ganacsiga, xiriirka iyo astaanta milkiilahooda ama maamulahoodu ku daray qaansheegyada;",
            "booqasho, kiraystaha iyo martigeliyuhu waxay arkaan magaca iyo lambarka taleefanka midba midka kale;",
            "dilaaliintu waxay arkaan koodhadhka tixraaca iyo xaaladda codsiyada ay keeneen, ma aha xiriirka kiraystaha;",
            "markaad wax ka weydiiso guri iib ah, milkiilihiisu wuxuu arkaa faahfaahintaada, sidoo kale dilaalka iibinaya haddii aad ka timid xiriirkiisa; markaad wax ka weydiiso liiska dilaal, dilaalkaas ayaa arka;",
            "horumariyaha, iyo shaqaalaha iibka iyo dilaaliinta uu oggolaado, waxay arkaan su'aalaha, macaamiisha iyo iibsadayaasha mashaariicdiisa; dilaalku wuxuu arkaa oo keliya su'aalaha iyo iibsadayaasha uu keenay; horumariyayaashu weligood ma arkaan diiwaannada midba midka kale;",
            "iibsaduhu wuxuu arkaa iibsashadiisa (lacag-bixinnada, dukumentiyada iyo wareejinta) kadib markuu geliyo koodhka iibsadaha ee warqaddiisa dalabka;",
            "maamulayaasha madashu waxay arki karaan diiwaannada si ay u maamulaan madasha, u hubiyaan milkiilayaasha, liisaska iyo sheegashooyinka, oo u xalliyaan khilaafaadka.",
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
            "Didit, hubinta aqoonsiga (sawirka aqoonsigaaga iyo sawir naftaada ah), oo keliya marka hubin la bilaabo;",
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
          "Waxaan haynaa xogta akoonkaaga inta akoonkaagu furan yahay. Heshiisyada, lacag bixinnada, qaansheegyada iyo taariikhda hubinta waxaa la hayaa kadib xiritaanka akoonka inta sharciyada canshuurta iyo kuwa kale u baahan yihiin. Diiwaanka kiraystaha waxaa la hayaa 7 sannadood kadib marka kiraystuhu baxo, kadibna magaca iyo xiriirka ku jira waa laga saaraa (qaddarrada iyo taariikhaha waxay u harayaan buugaagta milkiilaha). Akoon aad samaysay oo aan weligii xaqiijin iimaylkiisa oo aan xog lahayn waa la tirtiraa 30 maalmood kadib, xasuusin kadib. Diiwaannada la tirtiro marka hore waxay aadaan qashin-qubka, halkaas oo laga soo celin karo ama si buuxda looga saari karo. Tiriyeyaasha codsiyadu waxay dhammaadaan daqiiqado gudahood.",
        ],
      },
      {
        heading: "8. Ammaanka",
        body: [
          [
            "xiriir kasta waa sir (HTTPS);",
            "erayada sirta waa la hash gareeyay, lambarrada aqoonsiga iyo furayaasha barnaamijyada xaqiijintuna waa sir;",
            "waxaad shidi kartaa gelitaanka laba-tallaabo (koodh ka yimaada barnaamij xaqiijin kadib erayga sirta);",
            "gelitaankaaga waxaa lagu hayaa cookie ammaan ah oo qoraallada bogga aysan akhrin karin; beddelka erayga sirta wuxuu ka saaraa qalab kasta oo kale;",
            "helitaanku waa door ahaan, isbeddelada xasaasiga ah waa la diiwaangeliyaa, isku dayada soo noqnoqdana waa la xaddidaa.",
          ],
          "Ma jiro nidaam si buuxda u ammaan ah. Haddii aan ogaanno jebin saameysa adiga, waan kuu sheegi doonnaa adiga iyo Guddiyaha Ilaalinta Xogta sida sharcigu u baahan yahay.",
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
            "ch-device wuxuu aqoonsadaa qalabkan markaad gasho, si aan kaaga digno kuwa cusub;",
            "ch-lang wuxuu xasuustaa luqaddaada;",
            "ch-currency wuxuu xasuustaa lacagta qiimaha laguugu muujiyo;",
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
