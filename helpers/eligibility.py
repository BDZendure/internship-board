"""Screen public degree requirements locally, before preparing any model input."""
import re
import unicodedata

BACHELORS = 'bachelors'
GRADUATE = 'graduate_only'
UNCLEAR = 'unclear'

# Treat location codes, office software and job titles like Scrum Master as ordinary text.
_BS = re.compile(
    r"\b(?:bachelor(?:'s|s)?|undergrad(?:uate)?s?|baccalaureate|bs|bsc|ba|beng|btech|"
    r"(?:four|4)[- ]year degree|sophomore|rising (?:junior|senior)|college (?:junior|senior)|"
    r"junior(?: year| standing|\s*,?\s+(?:or |and )?senior))\b")
_GRAD = re.compile(
    r"\b(?:phd|dphil|doctor(?:ate|al)\w*|post[- ]?doc\w*|mba|msc|meng|mtech|mphil|"
    r"ms(?!\s+(?:office|excel|word|powerpoint|teams|sql|access|windows|outlook))|"
    r"ma(?=\s+(?:in|degree|program|students?|required|only)\b)|"
    r"master(?:'s|s)(?:[- ]level)?|master (?:of|degree|student|program)|"
    r"(?:post[- ]?)?grad(?:uate)?[- ](?:level|only|student\w*|degree|program|school|(?:summer )?intern\w*|studies)|"
    r"advanced degree)\b")
_NOT_BS = re.compile(
    r"\b(?:not (?:open|available) to|excludes?|no) (?:current )?undergrad(?:uate)?s?\b"
    r"|\b(?:undergrad(?:uate)?s?|bs|ba|bachelor(?:'s|s)?) (?:students? |applicants? |candidates? |degree holders? )?"
    r"(?:are )?(?:not eligible|ineligible|cannot apply|need not apply)\b")
_OPTIONAL = re.compile(
    r"\b(?:prefer(?:red|ably|ence)?|optional|a (?:plus|bonus)|nice to have|not (?:a )?require(?:d|ment)?|not necessary)\b")
_ENROLLMENT = re.compile(
    r"\b(?:pursuing|enrolled in|working (?:toward|on)|studying for|matriculated in|admitted to|enrollment in)\b")
_MANDATORY = re.compile(r'\b(?:must|only|mandatory|required|requires|minimum|currently|candidate|enrolled|pursuing)\b')
# Normalize dotted abbreviations before splitting independent requirements into clauses.
_DOTTED = re.compile(r'\b(?:ph\.?\s*d|d\.phil|[bm]\.(?:sc?|a|eng|tech)|m\.b\.a)\b\.?')


def _normalize(text):
    value = unicodedata.normalize('NFKC', str(text or '')).casefold().replace('’', "'").replace('‘', "'")
    return _DOTTED.sub(lambda m: re.sub(r'[.\s]', '', m.group()), value)


def _graduate_required(clause, grad, bs):
    """Recognize alternatives without treating a previous degree as current eligibility."""
    before, after = clause[:grad.start()], clause[grad.end():]
    if re.search(r'\b(?:work(?:ing)?|collaborat\w*) with (?:a )?$', before):
        return False
    if _OPTIONAL.search(clause) and (bs or not _ENROLLMENT.search(before)) and not re.search(
            r'^\s*(?:degree )?(?:is )?(?:mandatory|required|only)\b', after):
        return False
    if not bs:
        return True
    first, last = sorted((bs, grad), key=lambda m: m.start())
    between = clause[first.end():last.start()]
    if first is grad and re.search(r'\b(?:with|hold(?:ing)?|previous|prior)\b[^,]*$', between):
        return True
    if re.search(r'\bor\b|/', between):
        return False
    # "Pursuing an MS with a prior BS" and "BS completed, now enrolled in an MS".
    if re.search(r'\b(?:with|previous|prior|completed|earned|already|must|holding|hold)\b', between):
        return True
    if _ENROLLMENT.search(between) or re.search(r'\b(?:already earned|already completed)\b', clause[bs.end():]):
        return True
    if re.search(r'\b(?:only|mandatory|required)\b', after) and ',' not in between:
        return True
    return False


def _screen(text):
    value = _normalize(text)
    if _NOT_BS.search(value):
        return GRADUATE
    # Separate numbered requirements and independent enrollment clauses. Keep alternatives together.
    value = re.sub(r"\b(?:and|but)\s+(?=(?:must |currently |actively |enrolled |pursuing ))", ';', value)
    clauses = re.split(r"[;\n•]|\.\s+|\s+\d+\)\s+", value)
    found = bool(_BS.search(value))
    for clause in clauses:
        bs, grad = _BS.search(clause), _GRAD.search(clause)
        if not grad:
            continue
        # Some employers describe the two eligible student groups in separate bullets.
        if found and not bs and re.search(r'\balso (?:eligible|accepted|welcome)\b', clause):
            continue
        if found and not bs and 'graduate student' in clause and not _MANDATORY.search(clause):
            continue
        if _graduate_required(clause, grad, bs):
            return GRADUATE
    return BACHELORS if found else UNCLEAR


def degree_status(row, existing=None):
    """Check full fields before display truncation. A title restriction wins over boilerplate."""
    existing = existing or {}
    fields = [row.get('title'), existing.get('role'), row.get('qualifications'), existing.get('why')]
    fields.extend(row.get(k) for k in ('degree', 'degreeLevel', 'minimumDegree', 'degreeRequirement', 'education', 'educationLevel', 'roleType', 'expLevel'))
    levels = {_screen(field) for field in fields if field}
    if GRADUATE in levels:
        return GRADUATE
    if BACHELORS in levels or existing.get('degreeStatus') == BACHELORS:
        return BACHELORS
    return UNCLEAR
