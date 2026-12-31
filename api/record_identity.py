"""Compare the printed identity to a confirmed campus account, not an authenticity check."""
import re
import unicodedata
from fastapi import HTTPException

ERROR = ("We couldn't match this record to your account. Check the full name and any "
         "printed email, then try the original export.")


def full_name(text):
    # Preserve accents, order and every name component. No fuzzy or initials-only match.
    value = unicodedata.normalize("NFC", text).lower().replace("’", "'").replace("‐", "-")
    parts = value.split()
    if (not 2 <= len(parts) <= 9 or len(value)>120 or
            any(not re.fullmatch(r"[^\W\d_]+(?:['-][^\W\d_]+)*", part) for part in parts)
            or min(len(parts[0]),len(parts[-1])) < 2 or len(set(parts))<2
            or sum(c.isalpha() for c in value)<5
            or any(word in {'unknown','unnamed','null','none','anonymous','redacted','student','placeholder'}
                   or (len(word)>1 and len(set(word))==1) for word in parts)):
        raise HTTPException(422, ERROR)
    return ' '.join(parts)


def match_identity(pages, name, email, *, paginated=False):
    text = '\n'.join(pages)
    if not re.fullmatch(r'[^@\s]+@bison\.howard\.edu',email,re.ASCII|re.I):
        raise HTTPException(422,ERROR)
    labels = re.findall(r'(?:^|[ \t])(?:student name|name|student)[ \t]*:[ \t]*([^\n]*)',text,re.I|re.M)
    if len(labels)!=1 or full_name(labels[0])!=full_name(name):
        raise HTTPException(422,ERROR)
    emails=re.findall(r'[^\s:]+@[^\s]+',text)
    if (text.count('@')!=len(emails) or len(emails)>1 or len(re.findall(r'\be-?mail\s*:',text,re.I))>1
            or any(address.lower()!=email.lower() for address in emails)
            or re.search(r'\be-?mail\s*:',text,re.I) and not re.search(
                r'\be-?mail[ \t]*:[ \t]*'+re.escape(email)+r'[ \t]*$',text,re.I|re.M)):
        raise HTTPException(422,ERROR)
    if paginated:
        if not re.search(r'\bPrepared On:[ \t]*\S',pages[0],re.I) or not re.search(
                r'\bStudent Name:[ \t]*\S',pages[0],re.I):
            raise HTTPException(422,ERROR)
    for label, pattern in [(r'student id',r'[0-9]{6,12}'),(r'date of birth',r'\S[^\n]{2,38}')]:
        values=re.findall(r'\b'+label+r'[ \t]*:[ \t]*([^\n]*)',text,re.I)
        if (paginated and not values) or len(values)>1 or any(not re.fullmatch(pattern,v.strip()) for v in values):
            raise HTTPException(422,ERROR)
