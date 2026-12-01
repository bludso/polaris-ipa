import React from 'react'

const S = (props) => (
  <svg viewBox="0 0 24 24" width={props.size || 20} height={props.size || 20} fill={props.fill || 'currentColor'} className={props.className} onClick={props.onClick} style={props.style}>
    {props.children}
  </svg>
)

export const Home = (p) => <S {...p}><path d="M3 10.5 12 3l9 7.5V21a1 1 0 0 1-1 1h-5v-7h-6v7H4a1 1 0 0 1-1-1z" /></S>
export const Search = (p) => <S {...p}><circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" strokeWidth="2" /><path d="m20 20-4-4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></S>
export const Library = (p) => <S {...p}><path d="M4 3h4v18H4zM10 3h4v18h-4zM16 3h4v18h-4z" fillRule="evenodd" /></S>
export const Gear = (p) => <S {...p}><path d="M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7zm8.9 3.5a7 7 0 0 0-.1-1.1l2-1.6-2-3.4-2.4 1a7 7 0 0 0-1.9-1.1L16 3h-4l-.5 2.8a7 7 0 0 0-1.9 1.1l-2.4-1-2 3.4 2 1.6a7 7 0 0 0 0 2.2l-2 1.6 2 3.4 2.4-1a7 7 0 0 0 1.9 1.1L12 21h4l.5-2.8a7 7 0 0 0 1.9-1.1l2.4 1 2-3.4-2-1.6c.07-.36.1-.73.1-1.1z" transform="translate(-0.5)" /></S>
export const Play = (p) => <S {...p}><path d="M8 5v14l11-7z" /></S>
export const Pause = (p) => <S {...p}><path d="M6 5h4v14H6zM14 5h4v14h-4z" /></S>
export const Prev = (p) => <S {...p}><path d="M6 5h2v14H6zM20 5v14L10 12z" /></S>
export const Next = (p) => <S {...p}><path d="M16 5h2v14h-2zM4 5v14l10-7z" /></S>
export const Shuffle = (p) => <S {...p}><path d="M16 3h5v5M4 20 21 3M21 16v5h-5M15 15l6 6M4 4l5 5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></S>
export const Repeat = (p) => <S {...p}><path d="M17 2l4 4-4 4V6H7a4 4 0 0 0-4 4v1M7 22l-4-4 4-4v4h10a4 4 0 0 0 4-4v-1" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></S>
export const RepeatOne = (p) => <S {...p}><path d="M17 2l4 4-4 4V6H7a4 4 0 0 0-4 4v1M7 22l-4-4 4-4v4h10a4 4 0 0 0 4-4v-1" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /><path d="M11 10h1.5v4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></S>
export const Queue = (p) => <S {...p}><path d="M3 6h13v2H3zM3 11h13v2H3zM3 16h9v2H3zM18 7l4 5-4 5v-4h-3v-2h3z" /></S>
export const Volume = (p) => <S {...p}><path d="M4 9v6h4l5 4V5L8 9H4z" /><path d="M16 9a4 4 0 0 1 0 6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></S>
export const VolumeMute = (p) => <S {...p}><path d="M4 9v6h4l5 4V5L8 9H4z" /><path d="m16 9 5 6m0-6-5 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></S>
export const Heart = (p) => <S {...p}><path d="M12 21s-7.5-4.7-10-9.3C.5 8.5 2.6 5 6 5c2.2 0 3.7 1.2 4.5 2.6h3C14.3 6.2 15.8 5 18 5c3.4 0 5.5 3.5 4 6.7C19.5 16.3 12 21 12 21z" fill={p.liked ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth={p.liked ? 0 : 2} /></S>
export const Plus = (p) => <S {...p}><path d="M11 5h2v6h6v2h-6v6h-2v-6H5v-2h6z" /></S>
export const X = (p) => <S {...p}><path d="M6 6l12 12M18 6 6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></S>
export const Dots = (p) => <S {...p}><circle cx="5" cy="12" r="1.7" /><circle cx="12" cy="12" r="1.7" /><circle cx="19" cy="12" r="1.7" /></S>
export const Clock = (p) => <S {...p}><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="2" /><path d="M12 7v5l3 3" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></S>
export const Back = (p) => <S {...p}><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></S>
export const Mic = (p) => <S {...p}><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></S>
export const Users = (p) => <S {...p}><circle cx="9" cy="8" r="3.5" fill="none" stroke="currentColor" strokeWidth="2" /><path d="M2.5 20c.8-3.2 3.4-5 6.5-5s5.7 1.8 6.5 5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /><circle cx="17" cy="9" r="2.5" fill="none" stroke="currentColor" strokeWidth="2" /><path d="M15.5 14.5c2.6.2 4.5 1.9 5.2 4.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></S>
export const Link = (p) => <S {...p}><path d="M10 14a4 4 0 0 0 5.7 0l4-4a4 4 0 0 0-5.7-5.7l-1.5 1.5M14 10a4 4 0 0 0-5.7 0l-4 4a4 4 0 0 0 5.7 5.7l1.5-1.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></S>
export const Trash = (p) => <S {...p}><path d="M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></S>
export const Snowflake = (p) => <S {...p}><path d="M12 2v20M4 6l16 12M20 6 4 18" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /><path d="m12 2-2 4h4zM12 22l-2-4h4z" /></S>
export const Min = (p) => <S {...p}><path d="M5 12h14" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></S>
export const Max = (p) => <S {...p}><rect x="5" y="5" width="14" height="14" rx="1" fill="none" stroke="currentColor" strokeWidth="2" /></S>
export const Lyrics = (p) => <S {...p}><path d="M5 5h14M5 10h14M5 15h9" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /><circle cx="17.5" cy="17.5" r="2.5" fill="currentColor" /></S>
export const Expand = (p) => <S {...p}><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></S>
export const Check = (p) => <S {...p}><path d="m4 12.5 5 5L20 6.5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" /></S>
export const Grid = (p) => <S {...p}><rect x="4" y="4" width="7" height="7" rx="1" /><rect x="13" y="4" width="7" height="7" rx="1" /><rect x="4" y="13" width="7" height="7" rx="1" /><rect x="13" y="13" width="7" height="7" rx="1" /></S>
export const List = (p) => <S {...p}><path d="M9 6h11M9 12h11M9 18h11" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /><circle cx="4.5" cy="6" r="1.4" fill="currentColor" /><circle cx="4.5" cy="12" r="1.4" fill="currentColor" /><circle cx="4.5" cy="18" r="1.4" fill="currentColor" /></S>
export const Copy = (p) => <S {...p}><rect x="9" y="9" width="11" height="11" rx="2" fill="none" stroke="currentColor" strokeWidth="2" /><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1" fill="none" stroke="currentColor" strokeWidth="2" /></S>
export const Folder = (p) => <S {...p}><path d="M3 6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></S>
export const Thumb = (p) => <S {...p}><path d="M7 11V7l11 5-11 5z" /><path d="M4 17H2.5A1.5 1.5 0 0 1 1 15.5v-11A1.5 1.5 0 0 1 2.5 3h13A1.5 1.5 0 0 1 17 4.5V6" fill="none" stroke="currentColor" strokeWidth="2" /></S>
export const Pin = (p) => <S {...p}><path d="M12 2a5 5 0 0 0-5 5c0 3.5 5 11 5 11s5-7.5 5-11a5 5 0 0 0-5-5z" /><circle cx="12" cy="7" r="2" /></S>
export const PiP = (p) => <S {...p}><rect x="3" y="5" width="18" height="14" rx="2" fill="none" stroke="currentColor" strokeWidth="2" /><rect x="9" y="10" width="9" height="6" rx="1" fill="currentColor" /></S>
export const Menu = (p) => <S {...p}><path d="M5 7h14M5 12h14M5 17h14" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" /></S>
export const Cast = (p) => <S {...p}><path d="M3 5h18v14H3z" fill="none" stroke="currentColor" strokeWidth="2" /><path d="M6 17a4 4 0 0 1 4 4M6 13.5A7.5 7.5 0 0 1 13.5 21M6 10a11 11 0 0 1 11 11" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></S>
export const Monitor = (p) => <S {...p}><rect x="3" y="4" width="18" height="12" rx="2" fill="none" stroke="currentColor" strokeWidth="2" /><path d="M9 20h6M12 16v4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></S>
export const Phone = (p) => <S {...p}><rect x="7" y="2.5" width="10" height="19" rx="2.5" fill="none" stroke="currentColor" strokeWidth="2" /><path d="M11 18.5h2" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></S>
export const Dot = (p) => <S {...p}><circle cx="12" cy="12" r="6" fill="currentColor" /></S>
export const More = (p) => <S {...p}><circle cx="12" cy="5" r="1.7" /><circle cx="12" cy="12" r="1.7" /><circle cx="12" cy="19" r="1.7" /></S>
export const Sort = (p) => <S {...p}><path d="M8 5v12M4 13l4 4 4-4M16 19V7m0 0l-4 4m4-4 4 4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></S>
