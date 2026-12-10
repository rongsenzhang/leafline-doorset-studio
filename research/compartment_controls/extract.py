"""Reproduce the IFC links and compare missing evidence with Steutel's published controls."""
import argparse
import hashlib
import json
import re
from collections import defaultdict
from pathlib import Path
from urllib.request import urlopen

import ifcopenshell
from ifcopenshell.util.element import get_psets

COMMIT = 'cf818cb3a5cd3f21a5f2a4c782ddc130914586a6'
BASE = f'https://raw.githubusercontent.com/BowieSteutel/acc-nlp-firecodes/{COMMIT}/'
DIGESTS = {
    'input/use_case_correct.ifc': '3c16710fbcc3d25d6ec10cc1b5cbef1998fbefd8135559a18ec09fc19ac316f3',
    'input/use_case_incorrect.ifc': '5099fe0c4bbe167bc2e0013f9a1432647b049666dcf291f4916570cd0c0c8fb0',
    'output/compliance_report_correct.ttl': '4a53a3befd9bcdb7273ef3d6e47a83be519927771faee49ef0d2a44ee23be2be',
    'output/compliance_report_incorrect.ttl': 'c702559d4ece9dbd91ea018a7a5763b939d569ebeef4a271abdf95bb531917e7',
    'output/shapes.ttl': '282a7c6976bc7202fca056a6c2bc5d0e489d30db2e3c8e830a65c7ada31ca174',
}
SITE = Path(__file__).resolve().parents[2] / 'site'


def get_file(folder, source):
    path = folder / Path(source).name
    if not path.exists():
        with urlopen(BASE + source, timeout=45) as response:
            path.write_bytes(response.read())
    if source in DIGESTS and hashlib.sha256(path.read_bytes()).hexdigest() != DIGESTS[source]:
        raise ValueError(f'Unexpected source contents for {source}')
    return path


def properties(entity):
    return get_psets(entity).get('Other', {})


def inspect(model, allowed):
    spaces = model.by_type('IfcSpace')
    rooms = {s.id(): s for s in spaces if properties(s).get('Category') == 'Rooms'}
    areas = defaultdict(list)
    for space in spaces:
        if properties(space).get('Category') == 'Areas' and 'Fire Compartment' in (space.LongName or ''):
            areas[space.Name].append(space)
    outputs, class_issues, room_issues = [], set(), set()
    for door in sorted(model.by_type('IfcDoor'), key=lambda d: d.Tag):
        paths = [(fill, void) for fill in door.FillsVoids for void in fill.RelatingOpeningElement.VoidsElements
                 if void.RelatingBuildingElement.is_a('IfcWall')]
        host = paths[0][1].RelatingBuildingElement if len(paths) == 1 else None
        sides = []
        seen = set()
        for rel in sorted(door.ProvidesBoundaries, key=lambda r: r.RelatingSpace.id()):
            room = rooms.get(rel.RelatingSpace.id())
            if rel.PhysicalOrVirtualBoundary != 'PHYSICAL' or room is None or room.id() in seen:
                continue
            seen.add(room.id())
            code = properties(room).get('LocatedInCompartment')
            matches = areas.get(code, [])
            zone = matches[0] if len(matches) == 1 else None
            sides.append({'room':room.Name, 'boundaryStep':rel.id(), 'roomStep':room.id(),
                          'area':code, 'areaStep':zone.id() if zone else None})
            if properties(room).get('IsEnclosed') and not zone:
                room_issues.add(f'Space_{room.id()}')
        known = [s['area'] for s in sides if s['areaStep']]
        relationship = 'unresolved'
        if len(sides) == 2 and len(known) == 2:
            relationship = 'same assigned area' if known[0] == known[1] else 'different assigned areas'
        fire_class = properties(door).get('FireClass')
        if fire_class not in allowed:
            class_issues.add(f'Door_{door.id()}')
        outputs.append({'door':door.Tag, 'doorGuid':door.GlobalId, 'doorStep':door.id(),
                        'wall':host.Tag if host else None, 'wallGuid':host.GlobalId if host else None,
                        'fillsStep':paths[0][0].id() if host else None,
                        'voidsStep':paths[0][1].id() if host else None,
                        'openingStep':paths[0][0].RelatingOpeningElement.id() if host else None,
                        'sides':sides, 'relation':relationship, 'reactionClass':fire_class,
                        'modelledDoorResistanceMinutes':properties(door).get('FireResistance'),
                        'modelledWallResistanceMinutes':properties(host).get('FireResistance') if host else None,
                        'matchesResearchClassList':fire_class in allowed})
    return outputs, room_issues | class_issues


def build(folder):
    shapes = get_file(folder,'output/shapes.ttl').read_text()
    shape = shapes.split('bbl:C4_S4_2_P4_2_14_A4_92_SUB2_PROP1\n')[-1]
    allowed = re.findall(r'"([A-Z][0-9]?)"\^\^xsd:string', shape)
    if not allowed or 'sh:path ( pset:Other props:Fireclass )' not in shape:
        raise ValueError('Door-class shape unavailable')
    result = {'revision':COMMIT, 'sourceSha256':DIGESTS, 'reactionClasses':allowed, 'models':{}}
    for label in ('correct','incorrect'):
        model = ifcopenshell.open(str(get_file(folder,f'input/use_case_{label}.ifc')))
        doors, issues = inspect(model, allowed)
        report = get_file(folder,f'output/compliance_report_{label}.ttl').read_text()
        reference = set(re.findall(r'sh:focusNode inst:((?:Space|Door)_\d+)',report))
        if issues != reference or ('sh:conforms true' in report) != (not issues):
            raise ValueError(f'Published focus nodes differ in the {label} model')
        result['models'][label] = {'doors':doors, 'issueFocusNodes':sorted(issues)}
    return result


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--cache', type=Path, required=True)
    parser.add_argument('--output', type=Path, default=SITE / 'data/compartment-controls.json')
    args = parser.parse_args()
    args.cache.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(build(args.cache), indent=2) + '\n')
