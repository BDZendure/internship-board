"""Exercise degree screening before any listing can reach the scheduled reviewer."""
import contextlib
import io
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import time
from unittest.mock import patch

import review
import sync
from eligibility import BACHELORS, GRADUATE, UNCLEAR, degree_status

cases = {
    GRADUATE: [
        'Applicants must be pursuing a Ph.D. in computer science.',
        'M.S. or Ph.D. students only', 'Pursuing a Masters degree', 'MSc in progress',
        'Currently enrolled in a graduate degree program', 'Graduate students only',
        'Pursuing a doctoral degree', 'Doctorate in Computer Science', 'Applicants must be MBA students',
        'You must have completed a BS and be currently enrolled in a master’s degree program.',
        'BS in computer science. Current PhD enrollment required.',
        'Enrolled in an M.S. program with a prior BS in computer science',
        'Current master’s student with BS in CS', 'BS degree, now pursuing a PhD',
        'Undergraduate students are not eligible.', 'Must be a graduate student. Previous BA expected.',
        'Postdoctoral researchers', 'M.A. in progress', 'Pursuing MS (bachelor’s already earned)',
        'Master’s candidates only. Previously obtained a bachelor’s degree.',
        'Pursuing a Master’s or PhD with a BS in CS', 'BS in CS and MS required', 'BS applicants are not eligible',
        ('Other text. '*400)+'Must be a PhD candidate.',
    ],
    BACHELORS: [
        'Pursuing a B.S., M.S., or Ph.D. in Computer Science',
        'BSc or MSc student', 'BA or BS', 'BS/MS/PhD', 'BA/MA',
        'Pursuing a bachelor’s or advanced degree', 'Open to undergraduates or graduates',
        'Current undergraduate and graduate students are welcome.',
        'Junior, senior, or MS-level student.', 'Pursuing a BS in CS. MS preferred.',
        'Bachelor’s degree required, master’s preferred', 'Bachelor’s or higher',
        'Undergraduates can apply. Graduate students also welcome.',
        'Pursuing a BS or MS required', 'Bachelors degree. MS or PhD candidates also accepted.', 'Students currently pursuing an undergraduate degree',
    ],
    UNCLEAR: [
        '', 'Pursuing a degree in CS', 'Familiarity with MS Office', 'Masters preferred',
        'Work with PhD researchers', 'Scrum Master Intern', 'Boston, MA', 'New graduate',
        'Experience with MS Excel and MS Teams', 'PhD not required',
    ],
}
for expected, values in cases.items():
    for text in values:
        actual = degree_status(dict(qualifications=text))
        assert actual == expected, (text, actual, expected)
assert degree_status(dict(title='Engineering Intern (PhD)', qualifications='BS in CS')) == GRADUATE
assert degree_status(dict(title='Intern', degreeLevel='MS/PhD')) == GRADUATE
assert degree_status(dict(title='Intern', degreeLevel=['BS', 'MS', 'PhD'])) == BACHELORS

with TemporaryDirectory() as tmp:
    board = Path(tmp)/'Internships.html'
    jobs = [dict(id='prior', role='Redacted graduate intern', company='Hidden', location='Boston', rankedBy='gpt'),
            dict(id='fallback', role='Redacted', company='Hidden', location='Boston', why='Masters only')]
    original = sync.START+json.dumps(dict(boardId='a'*24,jobs=jobs))+'</script>'
    board.write_text(original)
    def job(n, title, qualifications):
        return dict(id=f'{n:024x}', company='Example', title=title, location='California',
                    postedDate=int(time.time()*1000), qualifications=qualifications)
    rows = [job(1,'Redacted Ph.D. Intern','BS in CS'),
            job(2,'Redacted','Required: currently pursuing a Master’s degree.'),
            job(3,'Systems Intern','BS, MS or PhD candidates'),
            job(4,'Software Intern','Python and Java')]
    def run(*args, body=''):
        with patch.object(review,'prefs',return_value={'exclude': set()}), \
                patch.object(sync,'BOARD',board),patch.object(sync,'listings',return_value=rows), \
                patch.object(sys,'argv',['sync.py',*args]),patch.object(sys,'stdin',io.StringIO(body)), \
                contextlib.redirect_stdout(io.StringIO()) as out:
            with patch.object(sync, 'resolve_links', return_value={}):
                sync.main()
            return out.getvalue()
    summary = run('--prepare-review','--rerank')
    header = json.loads(summary.splitlines()[0])
    assert header['count']==2 and header['degreeFiltered']==4
    token = header['batch']
    pending = board.parent/review.PENDING
    details = run('--review-details',token)
    for view in (summary,details,pending.read_text()):
        assert 'Redacted' not in view and 'Hidden' not in view and 'currently pursuing a Master' not in view
        assert BACHELORS in view and UNCLEAR in view
    assert board.read_text()==original
    snapshot = pending.read_text()
    old = json.loads(snapshot)
    del old['degreePolicy']
    pending.write_text(json.dumps(old))
    for operation in ('--review-details','--apply-review'):
        try:
            run(operation,token)
        except SystemExit as exc:
            assert 'Unscreened' in str(exc)
        else:
            raise AssertionError('Pre-filter batch must not be readable or applicable')
    pending.write_text(snapshot)
    run('--apply-review',token,body=json.dumps(dict(high={'0':'Strong software match.', '1':'Relevant infrastructure work.'},
                                                    medium={},maybe={},skip=[])))
    result=sync.read_board(board.read_text())
    assert result['jobs'][:2]==jobs
    assert result['sync']['degreeFiltered']==4
    assert [j['degreeStatus'] for j in result['jobs'][2:]]==[BACHELORS,UNCLEAR]
    assert all('Redacted' not in j['role'] for j in result['jobs'][2:])
print('PASS graduate-only exclusions, BS alternatives, unknown status, clean GPT output, reranking and stale-batch rejection.')
