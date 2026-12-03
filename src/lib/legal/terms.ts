import type { LegalDocs } from "@/lib/legal/types";

/**
 * Terms of Service (approved for launch 2026-12-02; to be reviewed again once
 * the platform is complete). English prevails over the translations.
 */
export const TERMS: LegalDocs = {
  en: {
    title: "Terms of Service",
    updatedLabel: "Last updated",
    intro: [
      'These Terms apply to everyone who uses {brand} ("we", "us", "the Platform"), on the website or in the installed app. By creating an account or using the Platform you agree to them. If you do not agree, please do not use the Platform.',
      "The Platform is also offered in Kiswahili and Somali. If a translation differs from the English text, the English text applies.",
    ],
    sections: [
      {
        heading: "1. What the Platform does",
        body: [
          "{brand} helps people find homes to rent or buy and helps owners and their teams run them: listings, applications, visits, leases, invoices, payments, maintenance, messages and reports.",
          "We provide the software. We are not a landlord, a tenant, an estate agent or a party to any lease, payment or commission agreement made through the Platform. Those agreements are between the people who make them.",
        ],
      },
      {
        heading: "2. Who can use it",
        body: [
          "You must be at least 18 years old and able to enter into a binding agreement.",
          "Give accurate information and keep it up to date. One account is for one person. Accounts created by an owner for their team or tenants become yours once you open the invitation.",
        ],
      },
      {
        heading: "3. Your account and its security",
        body: [
          "Keep your password private. You are responsible for what happens under your account. If you think someone else has used it, change your password (this signs out every other device) and tell us at {email}.",
          "A sign-in lasts up to 7 days on the website and 30 days in the installed app, and is renewed while you use it. We may sign you out to protect your account.",
        ],
      },
      {
        heading: "4. Roles",
        body: [
          [
            "Tenants find homes, apply, book visits, pay rent and raise requests.",
            "Owners list and manage their properties and decide who on their team can do what.",
            "Custodians, caretakers and agents work on an owner's properties with the permissions the owner gives them.",
            "Brokers market properties they have been authorized for and earn the commission agreed with the owner.",
            "Platform administrators run the Platform, check listings and claims, and help resolve disputes.",
          ],
          "Owners are responsible for what their team does on their properties.",
        ],
      },
      {
        heading: "5. Listings and property claims",
        body: [
          "Whoever publishes a listing must have the right to let the property and must keep the details, rent, photos and availability accurate. Photos must be your own or used with permission.",
          "Before a listing goes live, an automatic check compares its text and photos with other homes on the Platform. If it finds contact details, a possible duplicate or anything it cannot check, our team looks at the listing first.",
          "We may review, pause or remove any listing that looks inaccurate, unlawful or duplicated. An owner who says a listed property is theirs can claim it; our team checks the evidence before approving and may contact the owner on record.",
        ],
      },
      {
        heading: "6. Applications, leases and rent",
        body: [
          "Applying for a home does not create a tenancy. A tenancy starts only when the landlord approves it and the lease is in place.",
          "Leases, invoices, receipts and balances shown on the Platform are records of the agreement between tenant and landlord. Questions or disputes about rent, deposits, repairs or the condition of a home are for the tenant and landlord to settle; we can show them the records we hold.",
        ],
      },
      {
        heading: "7. Payments",
        body: [
          "Rent is paid to the landlord, never to us. Where a landlord has set it up, tenants can pay by M-Pesa or card through Paystack into the landlord's own accounts; the payment provider's terms also apply. Other payments are recorded by the landlord's team.",
          "A payment counts as received when the provider confirms it or the landlord records it. Refunds are between tenant and landlord. We are not responsible for a provider's delays or outages, but we keep the record of what happened.",
        ],
      },
      {
        heading: "8. Visits and reservations",
        body: [
          [
            "Only signed-in tenant accounts can book a visit. A visit is confirmed at once and lasts 30 minutes, within the visiting hours the property sets (East Africa Time).",
            "You can hold one upcoming visit per unit and three in total, booked from 2 hours to 30 days ahead. Each time slot can be taken once: the Platform will not book two visits at the same time for the same unit, host or tenant.",
            "The person who hosts the visit is the property's caretaker or agent, otherwise its custodian, otherwise the owner. Both sides get each other's name and phone number.",
            "If you cannot come, cancel so someone else can take the time. A host may cancel with a reason.",
            "After a successful visit the host may reserve the unit for that tenant for 7 days. The unit is hidden from other visitors, and their upcoming visits to it are cancelled with a notice. The property's team can release or extend a reservation.",
          ],
          "A reservation is not a lease and does not guarantee the home. Apply before it ends to keep your place.",
        ],
      },
      {
        heading: "9. Brokers and commission",
        body: [
          "Brokers market a property only after the owner authorizes them, on the commission terms they both accept. For rentals, commission is earned only on rent that is actually collected, at the agreed rate. It is paid after approval, with tax withheld where the law requires.",
          "When a tenant arrives through a broker's link, the Platform records who gets the credit. If that is disputed, a platform administrator decides on the evidence, and the earlier record is kept.",
          "Homes for sale: an owner may list a property or a unit they own on the Marketplace once we have checked it. The sale itself (price, contracts, transfer and payment) is agreed between buyer and seller outside the Platform, and {brand} is not a party to it. If a broker helps sell a home, their commission is the agreed percentage of the final sale price. It is owed when the owner marks the home sold to a buyer the broker brought, and the owner pays it to the broker directly. A platform administrator settles any dispute about it on the evidence.",
        ],
      },
      {
        heading: "10. Maintenance and tasks",
        body: [
          "Requests go to the property's team, who may assign them to staff or outside service providers. Costs above an owner's approval limit wait for the owner's decision.",
          "The Platform is not an emergency service. If anyone is in danger, call the emergency services first.",
        ],
      },
      {
        heading: "11. Messages and notifications",
        body: [
          "You always see notifications in the app. Email follows your settings. Text messages, when available, are sent for urgent matters only. Marketing emails are sent only if you turn them on, and every one has a one-click unsubscribe link.",
          "Keep messages respectful and about the home or the service.",
        ],
      },
      {
        heading: "12. Acceptable use",
        body: [
          "Do not:",
          [
            "give false information, list a property you have no right to let, or pretend to be someone else;",
            "harass, threaten or discriminate against anyone;",
            "copy or scrape data, or use the Platform to send spam;",
            "try to reach other people's accounts or data, get around limits or security, or upload harmful files;",
            "use the Platform for anything unlawful.",
          ],
          "We may remove content and limit or suspend accounts that break these rules.",
        ],
      },
      {
        heading: "13. Your content",
        body: [
          "You keep ownership of what you upload (photos, documents, messages). You allow us to store and show it to the people who need it to provide the service. Do not upload anything you do not have the right to share.",
        ],
      },
      {
        heading: "14. Suspension and closing your account",
        body: [
          "You can ask us to close your account at {email}. We may suspend or close an account that breaks these Terms or puts others at risk.",
          "Leases, payments, invoices and the audit history are kept after an account closes for as long as the law requires, because other people rely on them.",
        ],
      },
      {
        heading: "15. Availability and liability",
        body: [
          'We work to keep the Platform available, accurate and secure, but it is provided "as is" and may sometimes be unavailable.',
          "As far as the law allows, we are not liable for indirect or consequential losses, or for what landlords, tenants, brokers, service providers or payment providers do or fail to do. Nothing in these Terms limits rights that cannot be limited under the laws of Kenya.",
        ],
      },
      {
        heading: "16. Changes to these Terms",
        body: [
          "We may update these Terms as the Platform grows. We will tell you about important changes in the app or by email before they take effect. Using the Platform after that means you accept the updated Terms.",
        ],
      },
      {
        heading: "17. Law",
        body: [
          "These Terms are governed by the laws of Kenya, and the courts of Kenya hear any dispute about them.",
        ],
      },
      {
        heading: "18. Contact",
        body: ["Questions about these Terms: {email}."],
      },
    ],
  },
  sw: {
    title: "Masharti ya Huduma",
    updatedLabel: "Ilisasishwa mwisho",
    intro: [
      'Masharti haya yanamhusu kila mtu anayetumia {brand} ("sisi", "jukwaa"), kwenye tovuti au kwenye programu iliyosakinishwa. Kwa kufungua akaunti au kutumia jukwaa, unakubali masharti haya. Usipoyakubali, tafadhali usitumie jukwaa.',
      "Jukwaa linapatikana pia kwa Kiswahili na Kisomali. Tafsiri ikitofautiana na maandishi ya Kiingereza, maandishi ya Kiingereza ndiyo yanayotumika.",
    ],
    sections: [
      {
        heading: "1. Jukwaa linafanya nini",
        body: [
          "{brand} huwasaidia watu kupata nyumba za kupanga au kununua, na huwasaidia wamiliki na timu zao kuziendesha: matangazo, maombi, ziara, mikataba ya upangaji, ankara, malipo, matengenezo, ujumbe na ripoti.",
          "Sisi tunatoa programu. Sisi si mwenye nyumba, si mpangaji, si wakala wa nyumba wala si mhusika wa mkataba wowote wa upangaji, malipo au kamisheni unaofanywa kupitia jukwaa. Mikataba hiyo ni kati ya wale wanaoifanya.",
        ],
      },
      {
        heading: "2. Nani anaweza kulitumia",
        body: [
          "Ni lazima uwe na umri wa angalau miaka 18 na uweze kuingia katika mkataba unaokufunga kisheria.",
          "Toa taarifa sahihi na uzisasishe. Akaunti moja ni ya mtu mmoja. Akaunti zinazofunguliwa na mmiliki kwa ajili ya timu yake au wapangaji zinakuwa zako mara unapofungua mwaliko.",
        ],
      },
      {
        heading: "3. Akaunti yako na usalama wake",
        body: [
          "Weka nenosiri lako siri. Unawajibika kwa kinachofanyika chini ya akaunti yako. Ukidhani mtu mwingine ameitumia, badilisha nenosiri (hii inaondoa kila kifaa kingine) na utujulishe kupitia {email}.",
          "Kuingia hudumu hadi siku 7 kwenye tovuti na siku 30 kwenye programu iliyosakinishwa, na huongezwa unapoendelea kutumia. Tunaweza kukutoa ili kulinda akaunti yako.",
        ],
      },
      {
        heading: "4. Majukumu",
        body: [
          [
            "Wapangaji hutafuta nyumba, huomba, hupanga ziara, hulipa kodi na hutuma maombi.",
            "Wamiliki hutangaza na kusimamia mali zao na huamua nani katika timu yao anaweza kufanya nini.",
            "Wasimamizi, walinzi na mawakala hufanya kazi kwenye mali za mmiliki kwa ruhusa anazowapa mmiliki.",
            "Madalali hutangaza mali walizoidhinishiwa na hupata kamisheni waliyokubaliana na mmiliki.",
            "Wasimamizi wa jukwaa huendesha jukwaa, hukagua matangazo na madai, na husaidia kutatua mizozo.",
          ],
          "Wamiliki wanawajibika kwa kile timu yao inachofanya kwenye mali zao.",
        ],
      },
      {
        heading: "5. Matangazo na madai ya mali",
        body: [
          "Anayechapisha tangazo lazima awe na haki ya kupangisha mali hiyo na lazima ahakikishe maelezo, kodi, picha na upatikanaji ni sahihi. Picha lazima ziwe zako au zitumike kwa ruhusa.",
          "Kabla tangazo halijaonekana, ukaguzi wa kiotomatiki hulinganisha maandishi na picha zake na nyumba nyingine kwenye jukwaa. Ukipata mawasiliano, uwezekano wa kurudiwa au kitu usichoweza kukagua, timu yetu hukagua tangazo kwanza.",
          "Tunaweza kukagua, kusimamisha au kuondoa tangazo lolote linaloonekana si sahihi, haramu au lililorudiwa. Mmiliki anayesema mali iliyotangazwa ni yake anaweza kuidai; timu yetu hukagua ushahidi kabla ya kuidhinisha na inaweza kuwasiliana na mmiliki aliyesajiliwa.",
        ],
      },
      {
        heading: "6. Maombi, mikataba ya upangaji na kodi",
        body: [
          "Kuomba nyumba hakuanzishi upangaji. Upangaji huanza tu mwenye nyumba anapouidhinisha na mkataba upo.",
          "Mikataba, ankara, risiti na salio vinavyoonyeshwa kwenye jukwaa ni kumbukumbu za makubaliano kati ya mpangaji na mwenye nyumba. Maswali au mizozo kuhusu kodi, amana, matengenezo au hali ya nyumba ni ya mpangaji na mwenye nyumba kutatua; tunaweza kuwaonyesha kumbukumbu tulizonazo.",
        ],
      },
      {
        heading: "7. Malipo",
        body: [
          "Kodi hulipwa kwa mwenye nyumba, kamwe si kwetu. Pale mwenye nyumba ameweka mipangilio, wapangaji wanaweza kulipa kwa M-Pesa au kadi kupitia Paystack moja kwa moja kwenye akaunti za mwenye nyumba; masharti ya mtoa huduma wa malipo pia yanatumika. Malipo mengine hurekodiwa na timu ya mwenye nyumba.",
          "Malipo huhesabiwa kuwa yamepokelewa mtoa huduma anapoyathibitisha au mwenye nyumba anapoyarekodi. Kurejesha pesa ni kati ya mpangaji na mwenye nyumba. Hatuwajibiki kwa ucheleweshaji au hitilafu za mtoa huduma, lakini tunahifadhi kumbukumbu ya kilichotokea.",
        ],
      },
      {
        heading: "8. Ziara na uhifadhi",
        body: [
          [
            "Akaunti za wapangaji walioingia pekee ndizo zinaweza kupanga ziara. Ziara huthibitishwa papo hapo na huchukua dakika 30, ndani ya saa za ziara ambazo mali imeweka (saa za Afrika Mashariki).",
            "Unaweza kuwa na ziara moja ijayo kwa kila chumba na ziara tatu kwa jumla, zilizopangwa kuanzia saa 2 hadi siku 30 mbele. Kila nafasi ya muda inaweza kuchukuliwa mara moja tu: jukwaa halitapanga ziara mbili kwa wakati mmoja kwa chumba, mwenyeji au mpangaji yule yule.",
            "Anayekaribisha ziara ni mlinzi au wakala wa mali, la sivyo msimamizi wake, la sivyo mmiliki. Pande zote mbili hupata jina na namba ya simu ya mwenzake.",
            "Ikiwa hutaweza kufika, ghairi ili mtu mwingine apate nafasi hiyo. Mwenyeji anaweza kughairi akitoa sababu.",
            "Baada ya ziara iliyofanikiwa, mwenyeji anaweza kuhifadhi chumba kwa ajili ya mpangaji huyo kwa siku 7. Chumba hufichwa kwa wageni wengine, na ziara zao zijazo za chumba hicho hughairiwa kwa taarifa. Timu ya mali inaweza kuachilia au kuongeza muda wa uhifadhi.",
          ],
          "Uhifadhi si mkataba wa upangaji na haukuhakikishii nyumba. Omba kabla haujaisha ili ubakize nafasi yako.",
        ],
      },
      {
        heading: "9. Madalali na kamisheni",
        body: [
          "Madalali hutangaza mali tu baada ya mmiliki kuwaidhinisha, kwa masharti ya kamisheni ambayo wote wawili wamekubali. Kwa nyumba za kupangisha, kamisheni hupatikana tu kwa kodi iliyokusanywa kweli, kwa kiwango kilichokubaliwa. Hulipwa baada ya kuidhinishwa, na kodi ya serikali hukatwa pale sheria inapotaka.",
          "Mpangaji anapofika kupitia kiungo cha dalali, jukwaa hurekodi nani anapata sifa hiyo. Kukiwa na mzozo, msimamizi wa jukwaa huamua kwa kuzingatia ushahidi, na kumbukumbu ya awali huhifadhiwa.",
          "Nyumba zinazouzwa: mmiliki anaweza kutangaza Sokoni mali au chumba anachomiliki baada ya sisi kukikagua. Mauzo yenyewe (bei, mikataba, uhamisho na malipo) yanakubaliwa kati ya mnunuzi na muuzaji nje ya jukwaa, na {brand} si sehemu ya makubaliano hayo. Dalali akisaidia kuuza nyumba, kamisheni yake ni asilimia iliyokubaliwa ya bei ya mwisho ya mauzo. Inadaiwa mmiliki anapoweka nyumba kuwa imeuzwa kwa mnunuzi aliyeletwa na dalali, na mmiliki humlipa dalali moja kwa moja. Msimamizi wa jukwaa hutatua mzozo wowote kuhusu kamisheni hiyo kwa kuzingatia ushahidi.",
        ],
      },
      {
        heading: "10. Matengenezo na kazi",
        body: [
          "Maombi huenda kwa timu ya mali, ambayo inaweza kuyakabidhi kwa wafanyakazi au watoa huduma wa nje. Gharama zinazozidi kikomo cha idhini cha mmiliki husubiri uamuzi wa mmiliki.",
          "Jukwaa si huduma ya dharura. Ikiwa mtu yeyote yuko hatarini, piga simu huduma za dharura kwanza.",
        ],
      },
      {
        heading: "11. Ujumbe na arifa",
        body: [
          "Arifa huonekana kila wakati ndani ya programu. Barua pepe hufuata mipangilio yako. Ujumbe mfupi, unapopatikana, hutumwa kwa mambo ya dharura pekee. Barua pepe za matangazo hutumwa tu ukiziwasha, na kila moja ina kiungo cha kujiondoa kwa mbofyo mmoja.",
          "Weka ujumbe kwa heshima na kuhusu nyumba au huduma.",
        ],
      },
      {
        heading: "12. Matumizi yanayokubalika",
        body: [
          "Usifanye yafuatayo:",
          [
            "kutoa taarifa za uongo, kutangaza mali usiyo na haki ya kupangisha, au kujifanya mtu mwingine;",
            "kunyanyasa, kutishia au kumbagua mtu yeyote;",
            "kunakili au kuvuna data, au kutumia jukwaa kutuma barua taka;",
            "kujaribu kufikia akaunti au data za watu wengine, kukwepa vikomo au usalama, au kupakia faili hatari;",
            "kutumia jukwaa kwa jambo lolote lililo kinyume cha sheria.",
          ],
          "Tunaweza kuondoa maudhui na kuzuia au kusimamisha akaunti zinazovunja sheria hizi.",
        ],
      },
      {
        heading: "13. Maudhui yako",
        body: [
          "Unabaki kuwa mmiliki wa unachopakia (picha, nyaraka, ujumbe). Unaturuhusu kukihifadhi na kukionyesha kwa watu wanaokihitaji ili kutoa huduma. Usipakie kitu ambacho huna haki ya kukishiriki.",
        ],
      },
      {
        heading: "14. Kusimamishwa na kufunga akaunti yako",
        body: [
          "Unaweza kutuomba tufunge akaunti yako kupitia {email}. Tunaweza kusimamisha au kufunga akaunti inayovunja masharti haya au inayohatarisha wengine.",
          "Mikataba, malipo, ankara na historia ya ukaguzi huhifadhiwa baada ya akaunti kufungwa kwa muda ambao sheria inataka, kwa sababu watu wengine wanazitegemea.",
        ],
      },
      {
        heading: "15. Upatikanaji na dhima",
        body: [
          'Tunajitahidi kuweka jukwaa likipatikana, sahihi na salama, lakini linatolewa "kama lilivyo" na wakati mwingine huenda lisipatikane.',
          "Kwa kadiri sheria inavyoruhusu, hatuwajibiki kwa hasara zisizo za moja kwa moja au zinazofuata, wala kwa kile wenye nyumba, wapangaji, madalali, watoa huduma au watoa huduma za malipo wanachofanya au wasichofanya. Hakuna chochote katika masharti haya kinachopunguza haki ambazo haziwezi kupunguzwa chini ya sheria za Kenya.",
        ],
      },
      {
        heading: "16. Mabadiliko ya masharti haya",
        body: [
          "Tunaweza kusasisha masharti haya jukwaa linapokua. Tutakujulisha kuhusu mabadiliko muhimu ndani ya programu au kwa barua pepe kabla hayajaanza kutumika. Kuendelea kutumia jukwaa baada ya hapo kunamaanisha unakubali masharti yaliyosasishwa.",
        ],
      },
      {
        heading: "17. Sheria",
        body: [
          "Masharti haya yanaongozwa na sheria za Kenya, na mahakama za Kenya ndizo husikiliza mzozo wowote kuyahusu.",
        ],
      },
      {
        heading: "18. Mawasiliano",
        body: ["Maswali kuhusu masharti haya: {email}."],
      },
    ],
  },
  so: {
    title: "Shuruudaha Adeegga",
    updatedLabel: "Markii ugu dambeysay la cusbooneysiiyay",
    intro: [
      'Shuruudahan waxay khuseeyaan qof kasta oo isticmaala {brand} ("annaga", "madasha"), bogga internetka ama barnaamijka la rakibay. Markaad samayso akoon ama aad isticmaasho madasha, waxaad aqbashay shuruudahan. Haddii aadan aqbalin, fadlan ha isticmaalin madasha.',
      "Madasha waxaa sidoo kale lagu heli karaa Sawaaxili iyo Soomaali. Haddii tarjumaaddu ka duwanaato qoraalka Ingiriisiga, qoraalka Ingiriisiga ayaa la raacayaa.",
    ],
    sections: [
      {
        heading: "1. Waxa madashu qabato",
        body: [
          "{brand} waxay dadka ka caawisaa inay helaan guryo kiro ah ama iib ah, waxayna milkiilayaasha iyo kooxahooda ka caawisaa maamulkooda: liisaska, codsiyada, booqashooyinka, heshiisyada kirada, qaansheegyada, lacag bixinta, dayactirka, fariimaha iyo warbixinnada.",
          "Annagu waxaan bixinaa barnaamijka. Ma nihin milkiile, kirayste, wakiil guryo, mana nihin dhinac ka mid ah heshiis kiro, lacag bixin ama komishan oo madasha lagu sameeyo. Heshiisyadaas waxay u dhexeeyaan dadka sameeya.",
        ],
      },
      {
        heading: "2. Cidda isticmaali karta",
        body: [
          "Waa inaad jirtaa ugu yaraan 18 sano oo aad geli kartaa heshiis sharci ah.",
          "Bixi xog sax ah oo cusbooneysii. Hal akoon waxaa iska leh hal qof. Akoonnada uu milkiile u sameeyo kooxdiisa ama kiraystayaashiisa waxay noqdaan kuwaaga marka aad furto martiqaadka.",
        ],
      },
      {
        heading: "3. Akoonkaaga iyo ammaankiisa",
        body: [
          "Furahaaga sirta qarso. Adiga ayaa mas'uul ka ah waxa ka dhaca akoonkaaga. Haddii aad u malaynayso in qof kale isticmaalay, beddel furaha sirta (tani waxay ka saaraysaa qalab kasta oo kale) oo noogu soo sheeg {email}.",
          "Galitaanku wuxuu socdaa ilaa 7 maalmood bogga internetka iyo 30 maalmood barnaamijka la rakibay, waana la cusbooneysiiyaa inta aad isticmaalayso. Waxaan kaa saari karnaa si aan u ilaalino akoonkaaga.",
        ],
      },
      {
        heading: "4. Doorarka",
        body: [
          [
            "Kiraystayaashu waxay helaan guryo, codsadaan, qorsheeyaan booqashooyin, bixiyaan kiro oo gudbiyaan codsiyo.",
            "Milkiilayaashu waxay soo bandhigaan oo maamulaan hantidooda waxayna go'aamiyaan cidda kooxdooda ka mid ah waxa ay samayn karto.",
            "Maamulayaasha, ilaaliyayaasha iyo wakiillada waxay ka shaqeeyaan hantida milkiilaha iyagoo leh ogolaanshaha uu siiyo.",
            "Dilaaliintu waxay suuq-geeyaan hantida loo ogolaaday waxayna helaan komishanka lala heshiiyay milkiilaha.",
            "Maamulayaasha madashu waxay wadaan madasha, hubiyaan liisaska iyo sheegashooyinka, waxayna caawiyaan xallinta khilaafaadka.",
          ],
          "Milkiilayaashu waxay mas'uul ka yihiin waxa kooxdoodu ka sameeyaan hantidooda.",
        ],
      },
      {
        heading: "5. Liisaska iyo sheegashada hantida",
        body: [
          "Qofka daabaca liis waa inuu xaq u leeyahay inuu kireeyo hantida, waana inuu hubiyaa in faahfaahinta, kirada, sawirrada iyo helitaanku sax yihiin. Sawirradu waa inay kuwaaga yihiin ama ogolaansho lagu isticmaalo.",
          "Ka hor inta uusan liis soo bixin, hubin toos ah ayaa barbardhigta qoraalkiisa iyo sawirradiisa guryaha kale ee madasha. Haddii ay hesho xiriir, labalaab suurtagal ah ama wax aysan hubin karin, kooxdayadu ayaa marka hore eegta liiska.",
          "Waxaan dib u eegi karnaa, hakad gelin karnaa ama saari karnaa liis kasta oo u muuqda mid aan sax ahayn, sharci darro ah ama labalaaban. Milkiile sheegta in hanti la soo bandhigay ay tiisa tahay wuu sheegan karaa; kooxdeennu waxay hubisaa caddaynta ka hor ansixinta waxayna la xiriiri kartaa milkiilaha diiwaangashan.",
        ],
      },
      {
        heading: "6. Codsiyada, heshiisyada kirada iyo kirada",
        body: [
          "Codsashada guri ma abuurto kiro. Kiradu waxay bilaabataa oo keliya marka milkiiluhu ansixiyo oo heshiisku jiro.",
          "Heshiisyada, qaansheegyada, rasiidhada iyo haraaga madasha ka muuqda waa diiwaanno heshiiska u dhexeeya kiraystaha iyo milkiilaha. Su'aalaha ama khilaafaadka ku saabsan kirada, dammaanadda, dayactirka ama xaaladda guriga waxaa xalliya kiraystaha iyo milkiilaha; waxaan tusi karnaa diiwaannada aan hayno.",
        ],
      },
      {
        heading: "7. Lacag bixinta",
        body: [
          "Kirada waxaa la siiyaa milkiilaha, weligeed annaga lama siiyo. Meesha milkiiluhu dejiyay, kiraystayaashu waxay ku bixin karaan M-Pesa ama kaar iyagoo maraya Paystack si toos ah akoonnada milkiilaha; shuruudaha bixiyaha lacagtu sidoo kale way khuseeyaan. Lacagaha kale waxaa diiwaangeliya kooxda milkiilaha.",
          "Lacagi waxay noqotaa mid la helay marka bixiyuhu xaqiijiyo ama milkiiluhu diiwaangeliyo. Lacag celintu waxay u dhexaysaa kiraystaha iyo milkiilaha. Mas'uul kama nihin dib u dhaca ama cilladaha bixiyaha, laakiin waxaan haynaa diiwaanka waxa dhacay.",
        ],
      },
      {
        heading: "8. Booqashooyinka iyo haynta qolka",
        body: [
          [
            "Akoonnada kiraystayaasha soo galay oo keliya ayaa qorsheyn kara booqasho. Booqashadu isla markiiba waa la xaqiijiyaa waxayna qaadataa 30 daqiiqo, saacadaha booqashada ee hantidu dejisay gudahood (waqtiga Bariga Afrika).",
            "Waxaad yeelan kartaa hal booqasho oo soo socota qol kasta iyo saddex wadar ahaan, oo la qorsheeyay 2 saacadood ilaa 30 maalmood ka hor. Waqti kasta hal mar ayaa la qaadan karaa: madashu ma qorsheyneyso laba booqasho isku waqti ah oo isku qol, isku martigeliye ama isku kirayste ah.",
            "Qofka martigeliya booqashada waa ilaaliyaha ama wakiilka hantida, haddii kale maamulaheeda, haddii kale milkiilaha. Labada dhinacba waxay helaan magaca iyo lambarka taleefanka midka kale.",
            "Haddii aadan iman karin, jooji si qof kale u qaato waqtiga. Martigeliyuhu wuu joojin karaa isagoo sabab bixinaya.",
            "Booqasho guulaysata kadib, martigeliyuhu wuxuu qolka u hayn karaa kiraystahaas 7 maalmood. Qolka waa laga qariyaa booqdayaasha kale, booqashooyinkooda soo socdana waa la joojiyaa iyadoo la ogeysiinayo. Kooxda hantidu way sii deyn kartaa ama kordhin kartaa haynta.",
          ],
          "Haynta qolku ma aha heshiis kiro mana dammaanad qaado guriga. Codso ka hor inta aysan dhammaan si aad booskaaga u haysato.",
        ],
      },
      {
        heading: "9. Dilaaliinta iyo komishanka",
        body: [
          "Dilaaliintu waxay suuq-geeyaan hanti oo keliya kadib marka milkiiluhu u ogolaado, iyadoo la raacayo shuruudaha komishanka ay labadooduba aqbaleen. Guryaha kirada, komishanka waxaa laga helaa oo keliya kirada dhab ahaan la ururiyay, heerka la isku raacay. Waxaa la bixiyaa kadib ansixinta, canshuurtana waa laga jaraa meesha sharcigu dalbado.",
          "Marka kirayste ka yimaado xiriiriyaha dilaal, madashu waxay diiwaangelisaa cidda hesha mahadda. Haddii taas lagu muransan yahay, maamulaha madasha ayaa go'aamiya isagoo eegaya caddaynta, diiwaankii horena waa la hayaa.",
          "Guryaha iibka ah: milkiiluhu wuxuu Suuqa ku soo bandhigi karaa hanti ama qol uu leeyahay kadib marka aan hubinno. Iibka laftiisa (qiimaha, heshiisyada, wareejinta iyo lacag-bixinta) waxaa ku heshiiya iibsadaha iyo iibiyaha meel ka baxsan madasha, {brand}-na qayb kama aha. Haddii dilaal ka caawiyo iibinta guri, komishankiisu waa boqolkiiba la isku raacay ee qiimaha ugu dambeeya ee iibka. Waxaa lagu leeyahay marka milkiiluhu guriga u calaamadeeyo inuu u iibiyay iibsade uu dilaalku keenay, milkiiluhuna si toos ah ayuu dilaalka u siiyaa. Maamulaha madasha ayaa xalliya khilaaf kasta oo arrintaas ku saabsan isagoo eegaya caddaynta.",
        ],
      },
      {
        heading: "10. Dayactirka iyo hawlaha",
        body: [
          "Codsiyada waxaa loo diraa kooxda hantida, oo u xilsaari karta shaqaale ama bixiyayaal adeeg oo dibadeed. Kharashyada ka badan xadka ansixinta milkiilaha waxay sugaan go'aanka milkiilaha.",
          "Madashu ma aha adeeg degdeg ah. Haddii qof khatar ku jiro, marka hore wac adeegyada gargaarka degdegga ah.",
        ],
      },
      {
        heading: "11. Fariimaha iyo ogeysiisyada",
        body: [
          "Ogeysiisyada had iyo jeer waxaad ku aragtaa barnaamijka. Iimaylku wuxuu raacaa dejintaada. Fariimaha qoraalka ah, marka la heli karo, waxaa loo diraa oo keliya arrimaha degdegga ah. Iimaylada suuq-geynta waxaa la diraa oo keliya haddii aad shiddo, mid kastana wuxuu leeyahay xiriiriye ka bax hal gujin ah.",
          "Fariimaha ka dhig kuwo xushmad leh oo ku saabsan guriga ama adeegga.",
        ],
      },
      {
        heading: "12. Isticmaalka la oggol yahay",
        body: [
          "Waxyaabahan ha samayn:",
          [
            "inaad bixiso xog been ah, soo bandhigto hanti aadan xaq u lahayn inaad kireyso, ama iska dhigto qof kale;",
            "inaad dhibaateyso, u hanjabto ama takoorto qof kasta;",
            "inaad koobiyeyso ama soo ururiso xog, ama madasha u isticmaasho dirista fariimo aan la rabin;",
            "inaad isku dayto inaad gaarto akoonnada ama xogta dadka kale, ka gudubto xadka ama ammaanka, ama soo geliso faylal waxyeello leh;",
            "inaad madasha u isticmaasho wax sharci darro ah.",
          ],
          "Waxaan saari karnaa nuxurka oo xaddidi karnaa ama hakin karnaa akoonnada jebiya xeerarkan.",
        ],
      },
      {
        heading: "13. Nuxurkaaga",
        body: [
          "Waxaad sii lahaanaysaa waxa aad soo geliso (sawirro, dukumentiyo, fariimo). Waxaad noo ogolaanaysaa inaan kaydinno oo u muujinno dadka u baahan si aan adeegga u bixinno. Ha soo gelin wax aadan xaq u lahayn inaad wadaagto.",
        ],
      },
      {
        heading: "14. Hakinta iyo xiritaanka akoonkaaga",
        body: [
          "Waxaad naga codsan kartaa inaan xirno akoonkaaga {email}. Waxaan hakin karnaa ama xiri karnaa akoon jebiya shuruudahan ama dadka kale khatar galiya.",
          "Heshiisyada, lacag bixinta, qaansheegyada iyo taariikhda hubinta waa la hayaa kadib marka akoon la xiro inta sharcigu dalbado, sababtoo ah dad kale ayaa ku tiirsan.",
        ],
      },
      {
        heading: "15. Helitaanka iyo mas'uuliyadda",
        body: [
          'Waxaan ku dadaalnaa inaan madasha ka dhigno mid la heli karo, sax ah oo ammaan ah, laakiin waxaa loo bixiyaa "sida ay tahay" mararka qaarkoodna lama heli karo.',
          "Inta sharcigu oggol yahay, mas'uul kama nihin khasaaraha aan tooska ahayn ama ka dhashay, ama waxa milkiilayaasha, kiraystayaasha, dilaaliinta, bixiyayaasha adeegga ama bixiyayaasha lacagta ay sameeyaan ama ka gaabiyaan. Waxba shuruudahan kuma jiraan oo xaddida xuquuq aan la xaddidi karin sida waafaqsan sharciyada Kenya.",
        ],
      },
      {
        heading: "16. Isbeddelada shuruudahan",
        body: [
          "Waxaan cusbooneysiin karnaa shuruudahan marka madashu korto. Isbeddelada muhiimka ah waxaan kuugu sheegi doonnaa barnaamijka ama iimayl ka hor inta aysan dhaqan gelin. Isticmaalka madasha kadib taas macnaheedu waa inaad aqbashay shuruudaha la cusbooneysiiyay.",
        ],
      },
      {
        heading: "17. Sharciga",
        body: [
          "Shuruudahan waxaa xukuma sharciyada Kenya, maxkamadaha Kenya ayaana dhegeysta khilaaf kasta oo ku saabsan.",
        ],
      },
      {
        heading: "18. Xiriirka",
        body: ["Su'aalaha ku saabsan shuruudahan: {email}."],
      },
    ],
  },
};
