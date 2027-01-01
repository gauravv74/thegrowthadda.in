#!/usr/bin/env python3
"""One menu, one footer, one set of effects for every public page.

Edit header()/footer() or PAGES below, then run: python3 tools/shell/build.py
Safe to run again: it replaces the <header>, <footer> and the shell links in each page.
"""
import pathlib
import re

ROOT = pathlib.Path(__file__).resolve().parents[2]
V = '20270101a'
LOGIN = '<a class="btn btn-ghost" href="/my-courses.html">Login</a>'


def cta(href, text):
    return f'<a class="btn gx-cta" href="{href}">{text}</a>'


# page: (menu item to mark, buttons on the right, full menu?)
PAGES = {
    'index.html': ('', LOGIN + cta('#courses', 'Course chuniye'), True),
    'tenders.html': ('tenders', '<div class="t-nav-right" id="navRight"><a class="btn btn-sm btn-ghost" href="/login.html?next=%2Ftenders.html">Login</a></div>', True),
    'tender.html': ('tenders', '<div class="t-nav-right" id="navRight"></div>', True),
    't.html': ('', '', False),
    'gem-live-course.html': ('courses', cta('#pricing', 'Enroll ₹2,999'), True),
    'gem-recorded-course.html': ('courses', cta('#pricing', 'Enroll ₹999'), True),
    'tender-filing-product.html': ('filing', cta('#pricing', 'Pay ₹1,499'), True),
    'tender-filing-service.html': ('filing', cta('#pricing', 'Pay ₹1,999'), True),
    'masterclass-9.html': ('courses', cta('#pricing', 'Join ₹9'), True),
    'masterclass.html': ('courses', cta('#join', 'Seat lijiye ₹49'), True),
    'beginners.html': ('courses', cta('#plans', 'Enroll'), True),
    'shop-owners.html': ('courses', cta('#plans', 'Enroll'), True),
    # ad landing pages: logo and one button, so visitors do not wander off
    'beginners-lp.html': ('', cta('#enroll', 'Enroll'), False),
    'shop-owners-lp.html': ('', cta('#enroll', 'Enroll'), False),
    'login.html': ('', '<div class="p-nav-right" id="navRight"></div>', True),
    'my-courses.html': ('', '<div class="p-nav-right" id="navRight"></div>', True),
    'learn.html': ('', '<div class="p-nav-right" id="navRight"></div>', True),
    'tender-account.html': ('tenders', '<div class="t-nav-right"><a class="btn btn-sm btn-ghost" href="/tenders.html">All tenders</a><button class="btn btn-sm btn-ghost" id="logout">Logout</button></div>', True),
}


def header(on, right, full):
    cur = lambda k: ' class="on"' if k == on else ''
    menu = f'''
      <nav class="gx-menu" id="gxMenu" aria-label="Main">
        <a href="/tenders.html"{cur('tenders')}>Tenders</a>
        <details class="gx-drop">
          <summary{cur('courses')}>Courses</summary>
          <div class="gx-panel">
            <a href="/gem-live-course.html"><b>Live Course</b><span>Teacher ke saath, live doubts</span><em>₹2,999</em></a>
            <a href="/gem-recorded-course.html"><b>Recorded Course</b><span>Apne time par dekhiye</span><em>₹999</em></a>
          </div>
        </details>
        <a href="/index.html#filing"{cur('filing')}>Tender filing</a>
        <a href="/index.html#how">GeM ke 4 steps</a>
        <a href="/my-courses.html">My courses</a>
      </nav>''' if full else ''
    burger = '<button class="gx-burger" type="button" aria-label="Menu" aria-expanded="false" aria-controls="gxMenu"><i></i><i></i></button>' if full else ''
    return f'''<header class="gx">
    <div class="gx-in">
      <a class="gx-logo" href="/index.html"><img src="/assets/mark-dark.svg" alt="" width="34" height="28">The Growth Adda</a>{menu}
      <div class="gx-right">{right}{burger}</div>
    </div>
  </header>'''


FOOTER = '''<footer class="gf">
    <div class="gf-in">
      <div class="gf-b"><a class="gx-logo" href="/index.html"><img src="/assets/mark-light.svg" alt="" width="34" height="28">The Growth Adda</a><p>GeM par business karna, Hindi mein.</p></div>
      <nav aria-label="Courses"><b>Courses</b><a href="/gem-live-course.html">Live Course</a><a href="/gem-recorded-course.html">Recorded Course</a></nav>
      <nav aria-label="Tenders"><b>Tenders</b><a href="/tenders.html">Khule tenders</a><a href="/tenders.html#pricing">Pro plans</a><a href="/tender-account.html">Mere tenders</a><a href="/index.html#filing">Tender filing</a></nav>
      <nav aria-label="Contact"><b>Baat kariye</b><a href="https://wa.me/918007974088" target="_blank" rel="noopener">WhatsApp</a><a href="tel:+918007974088">+91 80079 74088</a><a href="mailto:contact@thegrowthadda.in">contact@thegrowthadda.in</a><a href="https://www.instagram.com/thegrowthadda.in/" target="_blank" rel="noopener">Instagram</a></nav>
    </div>
    <p class="gf-s">The Growth Adda is an independent platform, not affiliated with Government e-Marketplace. Courses and tender filing do not guarantee tender eligibility, award or income. Always check the original bid document before bidding. © 2026 The Growth Adda</p>
  </footer>'''
NO_FOOTER = {'login.html', 'my-courses.html', 'learn.html', 'tender-account.html'}


def build():
    for name, (on, right, full) in PAGES.items():
        p = ROOT / name
        s = p.read_text()
        s, n = re.subn(r'<header class="(?:nav|site-header|lp2-header|gx)[^"]*">.*?</header>', lambda m: header(on, right, full), s, count=1, flags=re.S)
        assert n == 1, f'{name}: header not found'
        if name not in NO_FOOTER:
            s, n = re.subn(r'<footer\b.*?</footer>', lambda m: FOOTER, s, count=1, flags=re.S)
            assert n == 1, f'{name}: footer not found'
        s = re.sub(r'\n? *<link rel="stylesheet" href="/css/shell\.css[^>]*>| *<script src="/js/shell\.js[^>]*></script>', '', s)
        s = s.replace('</head>', f'  <link rel="stylesheet" href="/css/shell.css?v={V}"><script src="/js/shell.js?v={V}" defer></script>\n</head>', 1)
        p.write_text(s)
        print('ok', name)


if __name__ == '__main__':
    build()
