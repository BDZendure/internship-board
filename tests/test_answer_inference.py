"""Only infer answers that follow from the applicant's explicit selections."""
from queue_mcp import disclosure_inferences


def infer(answers, defaults):
    original = answers.copy(), defaults.copy()
    inferred = disclosure_inferences(answers, defaults)
    assert (answers, defaults) == original, 'Inferences must not rewrite saved answers'
    return inferred


not_veteran = {'veteran': 'No'}
not_protected = {'veteran': 'Not a protected veteran'}
protected = {'veteran': 'Protected veteran'}
decline = 'Prefer not to answer'

# A negative general answer settles protected status. The converse is ambiguous.
assert infer({}, not_veteran) == {**not_protected, 'militaryVeteran': 'No'}
assert infer(not_protected, {}) == {}
assert infer(not_protected, {'veteran': 'Yes'}) == {
    'militaryVeteran': 'Yes', 'veteranOrActiveMilitary': 'Yes'
}
assert infer(protected, {}) == {'militaryVeteran': 'Yes', 'veteranOrActiveMilitary': 'Yes'}

# A combined question needs both negatives or one affirmative.
assert infer({'activeMilitary': 'No'}, not_veteran) == {
    **not_protected, 'militaryVeteran': 'No', 'veteranOrActiveMilitary': 'No'
}
assert infer({'activeMilitary': 'Yes'}, {}) == {'veteranOrActiveMilitary': 'Yes'}
assert infer({**not_protected, 'activeMilitary': 'No'}, {}) == {}
assert 'veteranOrActiveMilitary' not in infer({'activeMilitary': decline}, not_veteran)
assert 'veteran' not in infer({'veteran': decline}, not_veteran)
assert infer(protected, not_veteran) == {}

# Demographic categories and time periods carry different meanings.
assert infer({}, {}) == {}
assert infer({'veteran': '', 'activeMilitary': ''}, {'veteran': ''}) == {}
assert infer({'race': 'Asian', 'gender': 'Woman', 'pronouns': 'she/her'}, {}) == {}
for subgroup in ('East Asian', 'South Asian', 'Southeast Asian'):
    assert infer({'race': subgroup}, {}) == {'raceGeneral': 'Asian'}
for race in ('Asian', 'White', 'Native Hawaiian or Pacific Islander', 'Two or more races', decline, ''):
    assert infer({'race': race}, {}) == {}
for disability in ('Yes, now or in the past', 'No, never', decline):
    assert 'currentDisability' not in infer({'disability': disability}, {})

print('PASS one-way veteran inferences, combined service questions and disclosure boundaries.')

from queue_mcp import employment_inferences
assert employment_inferences({}, {}) == {}
assert employment_inferences({'sponsorship':'Yes'}, {}) == {}
assert employment_inferences({'sponsorship':'No'}, {}) == {'sponsorshipNow':'No','sponsorshipFuture':'No'}
assert employment_inferences({'sponsorshipNow':'No'}, {}) == {}
assert employment_inferences({'sponsorshipNow':'Yes'}, {}) == {'sponsorship':'Yes'}
assert employment_inferences({'sponsorshipNow':'No','sponsorshipFuture':'No'}, {}) == {'sponsorship':'No'}
assert employment_inferences({'sponsorshipNow':'No','sponsorship':'Yes'}, {}) == {'sponsorshipFuture':'Yes'}
assert employment_inferences({}, {'anyEmployer':'Yes'}) == {'authorization':'Yes'}
assert employment_inferences({'authorization':'Yes'}, {}) == {}
assert employment_inferences({'sponsorship':'No','sponsorshipFuture':'Yes'}, {}) == {}
print('PASS employment inference scope and time periods.')

from queue_mcp import add_inferences

conflicts = {'profile': {'demographics': protected, 'employment': {
    'sponsorship':'No','sponsorshipNow':'Yes','authorization':'No'}}, 'use_saved_disclosures':True}
add_inferences(conflicts, {'veteran':'No','anyEmployer':'Yes'})
assert 'inferred_answers' not in conflicts
assert 'veteranOrActiveMilitary' in conflicts['answer_conflicts']['demographics']
assert set(conflicts['answer_conflicts']['employment']) == {'authorization','anyEmployer','sponsorship','sponsorshipNow','sponsorshipFuture'}
for profile, allow in [({},True), ({'personal':{}},True), ({'demographics':{'race':'East Asian'}},False)]:
    result={'profile':profile,'use_saved_disclosures':allow}
    add_inferences(result, {'veteran':'No','anyEmployer':'Yes'})
    assert 'inferred_answers' not in result and 'answer_conflicts' not in result
print('PASS conflict detection and requested disclosure scopes.')
