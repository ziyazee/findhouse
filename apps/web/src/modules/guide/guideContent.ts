export type Track = 'broker' | 'guest'

export const TRACKS: Track[] = ['broker', 'guest']

export interface GuideStep {
  title: string
  text: string
  /** File in public/guide/, or `whatsapp` for the drawn chat. */
  image: string
  alt: string
  tip?: string
}

export interface GuideFaq {
  q: string
  a: string
}

export interface TrackContent {
  label: string
  heading: string
  intro: string
  steps: GuideStep[]
  faq: GuideFaq[]
}

export const GUIDE: Record<Track, TrackContent> = {
  broker: {
    label: 'I’m a broker',
    heading: 'List a home in a few minutes',
    intro: 'Send a property on WhatsApp, check the listing FindHouse builds, and share one link with tenants.',
    steps: [
      {
        title: 'Create your account',
        text: 'Ask FindHouse to add your WhatsApp number. Then open Register, enter that number, and choose your name and a password. Your name becomes your public site address.',
        image: 'register.jpg',
        alt: 'The Register screen asking for your WhatsApp number',
      },
      {
        title: 'Send the home on WhatsApp',
        text: 'From your registered number, send photos, videos and one message with the rent, area and rooms. When everything is sent, reply “done”.',
        image: 'whatsapp',
        alt: 'A WhatsApp chat with room photos, the rent and area, and the word done',
        tip: 'Everything you send before “done” belongs to the same property.',
      },
      {
        title: 'Find it in My properties',
        text: 'About 20 seconds later the listing appears, with details read from your message and photos sorted by room. Filter by Active, Draft or Rented.',
        image: 'properties.jpg',
        alt: 'My properties, showing a listing card with its photo, status and title',
        tip: 'A property stays a Draft until it has a rent and at least one photo.',
      },
      {
        title: 'Check the details and share',
        text: 'Open a property to fix anything, add photos or change its status. Tap the share button to send the public link, or open Public page to see exactly what tenants see.',
        image: 'property.jpg',
        alt: 'A property page with the rent, rooms, Public page button and share button',
      },
      {
        title: 'Share your own site',
        text: 'Profile shows your public page: every public listing in one place, with your number and reviews from visitors. Mark a home Private to keep it off this page; its link still works.',
        image: 'profile.jpg',
        alt: 'The Profile screen with property counts and the Your public page link',
      },
      {
        title: 'See how listings do',
        text: 'Performance counts how often your pages were opened and how many people called or messaged you from them.',
        image: 'performance.jpg',
        alt: 'Performance, showing views, properties listed, WhatsApp and phone call counts',
      },
    ],
    faq: [
      {
        q: 'Why is my property marked Draft?',
        a: 'It needs a rent (or price) and at least one photo. Open it, add what’s missing, and it becomes Active automatically.',
      },
      {
        q: 'My WhatsApp submission didn’t become a listing.',
        a: 'The message may have had no usable details, or the photos couldn’t be downloaded. Send the property again and reply “done”, or use Add property to enter it by hand.',
      },
      {
        q: 'Who can see a listing?',
        a: 'Anyone with its link. Public listings also appear on your site; private ones don’t, and search engines skip them.',
      },
      {
        q: 'Does deleting a property delete my WhatsApp messages?',
        a: 'No. The listing and its photos are removed; the original messages stay on record.',
      },
    ],
  },
  guest: {
    label: 'I’m looking for a home',
    heading: 'Find a home and reach the broker',
    intro: 'No app and no account. Open the link a broker sent you and contact them straight from the page.',
    steps: [
      {
        title: 'Open the link',
        text: 'The broker sends you a link on WhatsApp. It opens the home’s page with the rent, deposit, rooms and furnishing at the top.',
        image: 'listing.jpg',
        alt: 'A listing page with a large room photo, the title, area and monthly rent',
      },
      {
        title: 'Look around, then get in touch',
        text: 'Scroll for every photo and the full property details; tap a photo to zoom in. When you’re ready, use Call or WhatsApp at the bottom of the page.',
        image: 'listing-contact.jpg',
        alt: 'Property details on a listing page, with Call and WhatsApp buttons at the bottom',
        tip: 'WhatsApp opens with a message about this home already written for you.',
      },
      {
        title: 'See the broker’s other homes',
        text: 'Every broker has a page with all their public listings and their contact buttons. Tap More homes next to the broker’s name near the end of a listing.',
        image: 'broker-site.jpg',
        alt: 'A broker’s public page with their name, contact buttons and available homes',
      },
      {
        title: 'Leave a review',
        text: 'Further down the broker’s page you can read what other visitors said. Tap Write a review to add a star rating and a few words of your own.',
        image: 'broker-reviews.jpg',
        alt: 'The Reviews section of a broker’s page, with the Write a review button',
      },
    ],
    faq: [
      {
        q: 'Do I need to sign up?',
        a: 'No. Listing pages and broker pages open for anyone, with no account.',
      },
      {
        q: 'Who am I talking to when I call or message?',
        a: 'The broker who listed the home. The call or chat goes straight to their number; FindHouse doesn’t see it.',
      },
      {
        q: 'The page says the home is no longer listed.',
        a: 'The broker has rented it out or removed it. Ask them for similar homes, or check their page for others.',
      },
    ],
  },
}

export const trackFromHash = (hash: string): Track => (hash === '#guest' ? 'guest' : 'broker')
