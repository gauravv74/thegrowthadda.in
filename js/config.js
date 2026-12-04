/**
 * The Growth Adda — edit this file to update the site.
 *
 * Leave a value null until it is confirmed. The page hides unconfirmed
 * course facts, testimonials, screenshots and tender rows.
 * Do not add fees, seat limits, discounts, student counts or listings
 * unless they are real.
 *
 * Screenshots: blur phone numbers, IDs, bank details and personal names first.
 */
window.SITE_CONFIG = {
  brand: {
    name: "The Growth Adda",
    domain: "thegrowthadda.in",
    url: "https://thegrowthadda.in/",
    instagram: "https://www.instagram.com/thegrowthadda.in/",
    phoneDisplay: "+91 80079 74088",
  },

  links: {
    courseEnquiry:
      "https://wa.me/918007974088?text=Hi%20Growth%20Adda%2C%20please%20share%20your%20GeM%20course%20fees%2C%20syllabus%20and%20upcoming%20batch%20details.",
    masterclassEnquiry:
      "https://wa.me/918007974088?text=Hi%20Growth%20Adda%2C%20I%20want%20to%20join%20the%20%E2%82%B949%20GeM%20masterclass%20on%20Sunday%2029%20November%20at%2010%20AM.",
    cityListRequest:
      "https://wa.me/918007974088?text=Hi%20Growth%20Adda%2C%20please%20share%20the%20pre-bid%20list%20for%20my%20city.",
    whatsappNumber: "918007974088",
    privacy: null,
    terms: null,
  },

  /**
   * Plans shown on every page that has a [data-plans] container.
   *
   * PAYMENT: paste the Razorpay details into each plan's `razorpay` block.
   *   - Payment Button: razorpay.buttonId = "pl_XXXXXXXXXXXXXX"
   *       (Dashboard > Payment Button > copy the id from data-payment_button_id)
   *   - Payment Link:   razorpay.link = "https://rzp.io/rzp/xxxx"
   *       (use this if you only have a link; it opens in a new tab)
   * Leave both null and the card shows a WhatsApp button instead of a Pay button.
   * Use a different button/link for each plan so the amounts match.
   */
  pricing: {
    plans: [
      {
        id: "recorded",
        name: "Recorded Sessions",
        price: "₹1,999",
        tagline: "GeM course as recorded sessions.",
        // Dedicated page for this course (used by the "Enroll" button on cards).
        page: "recorded.html",
        points: [
          "The course as recorded sessions",
          "Confirm access and support details on WhatsApp before paying",
        ],
        razorpay: { buttonId: "pl_U2wIMHH0D1kU4v", link: null },
      },
      {
        id: "live",
        name: "Live Classes",
        price: "₹2,999",
        tagline: "GeM course in live classes.",
        // Dedicated page for this course (used by the "Enroll" button on cards).
        page: "live.html",
        badge: "Live",
        featured: true,
        points: [
          "The course as live classes",
          "Confirm the batch start date and timing on WhatsApp before paying",
        ],
        razorpay: { buttonId: "pl_U3XsgZz2mwGJlJ", link: null },
      },
    ],
  },

  course: {
    // Display text, exactly as it should appear. null hides the row.
    fee: null,
    batchStart: null,
    duration: null,
    format: null,
    language: null,
    support: null,
    // true, false, or null. null means "not confirmed" — the FAQ will not claim the list is included.
    prebidListIncluded: null,
  },

  // "proposed" until the owner confirms the batch syllabus. Then set "confirmed".
  curriculumStatus: "proposed",

  curriculum: [
    {
      title: "GeM basics and buyer–seller roles",
      summary:
        "What GeM is, the roles of buyer and seller, and how a simple purchase moves forward.",
    },
    {
      title: "Seller registration and document preparation",
      summary:
        "Which documents are usually needed for registration, and how to check them before submitting.",
    },
    {
      title: "OEM versus reseller roles and authorisation requirements",
      summary:
        "The difference between a manufacturer/OEM and a reseller, and in which bids authorisation may be asked for.",
    },
    {
      title: "Product categories, specifications and catalogue basics",
      summary:
        "Choosing a category, reading specifications, and catalogue listing basics.",
    },
    {
      title: "Finding relevant tenders",
      summary:
        "How to find bids related to your product or service, and how to skip the ones that don’t match.",
    },
    {
      title: "Reading eligibility, turnover, experience and EMD requirements",
      summary:
        "How to read eligibility, turnover, experience and EMD conditions in a bid document.",
    },
    {
      title: "Understanding pre-bid meetings and preparing questions",
      summary:
        "What a pre-bid meeting is, how to read venue or online instructions, and how to prepare useful questions.",
    },
    {
      title: "Pricing, costing, GST considerations and delivery planning",
      summary:
        "How to think about bid price with cost, GST and delivery time together.",
    },
    {
      title: "Preparing and submitting bid documents",
      summary:
        "Collecting the requested papers, checking formats, and a review checklist before submission.",
    },
    {
      title: "Order fulfilment, invoicing, payment tracking and common mistakes",
      summary:
        "A practical understanding of delivery, invoicing and payment tracking after an order, and common mistakes.",
    },
  ],

  // Real records only. Leave this array empty until a listing is checked.
  // City filter uses projectCity. Keep the meeting venue separate.
  // {
  //   tenderRef: "GEM/2026/B/0000000",
  //   buyer: "Buyer organisation",
  //   requirement: "What is being procured",
  //   projectCity: "Jaipur",
  //   venue: "Exact venue, or the online joining instruction",
  //   meetingDate: "2026-04-18",
  //   meetingTime: "11:00",
  //   timezone: "Asia/Kolkata",
  //   mode: "online", // "online", "in-person", or "hybrid"
  //   submissionDeadline: "20 Apr 2026, 6:00 pm IST",
  //   sourceUrl: "https://bidplus.gem.gov.in/...",
  //   lastChecked: "2026-04-01",
  //   limitations: "What could not be verified from the official notice"
  // }
  prebid: {
    records: [],
  },

  trust: {
    // { name: "", role: "", bio: "", photo: "assets/instructor.jpg" }
    instructor: null,
    // { title: "", src: "https://www.youtube.com/watch?v=..." }
    video: null,
    // { src: "assets/lesson.jpg", alt: "", caption: "" }
    screenshots: [],
    // { quote: "", name: "", detail: "" }
    testimonials: [],
  },
};
