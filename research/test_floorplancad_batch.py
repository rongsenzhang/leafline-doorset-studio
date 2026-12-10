"""Local, invented annotation fragments exercise archive, ID and zero-count rules."""
import io
from pathlib import Path
import tarfile
import tempfile
import unittest
import zipfile

import floorplancad_batch as batch


def svg(body):
    return ('<svg xmlns="http://www.w3.org/2000/svg">' + body + '</svg>').encode()


def write_archive(path, files):
    if path.suffix == ".zip":
        with zipfile.ZipFile(path, "w") as archive:
            for name, data in files:
                archive.writestr(name, data)
    else:
        with tarfile.open(path, "w:xz") as archive:
            for name, data in files:
                entry = tarfile.TarInfo(name)
                entry.size = len(data)
                archive.addfile(entry, io.BytesIO(data))


class BatchTests(unittest.TestCase):
    def test_raw_ids_instances_and_zeroes_in_archives(self):
        # Raw ID 3 is a single door. ID 8 is a rolling door.
        single = svg('<path semantic-id="3" instance-id="0"/><circle semantic-id="3" instance-id="0"/>'
                     '<path semantic-id="3" instance-id="-1"/><path semantic-id="8" instance-id="1"/>'
                     '<path semantic-id="7" instance-id="2"/><path semantic-id="1" instance-id="2"/>')
        only_wall = svg('<rect semantic-id="1" instance-id="-1"/>')
        with tempfile.TemporaryDirectory() as directory:
            one = Path(directory) / "train.zip"
            two = Path(directory) / "test.tar.xz"
            write_archive(one, [("train/svg_gt/a.svg", single), ("train/svg_gt/b.svg", only_wall),
                                ("coco_vis/unread.svg", b"not a drawing"), ("png/a.png", b"image")])
            write_archive(two, [("svg_gt/a.svg", single), ("svg_gt/c.svg", single),
                                ("svg_gt/d.svg", svg('<path/>'))])
            report = batch.run([one, two], "source", {"svg_gt"})
            totals = report["total"]
            self.assertEqual(len(report["archives"]), 2)
            self.assertEqual(totals["svg_members"], 5)
            self.assertEqual(totals["drawings"], 4)
            self.assertEqual(totals["repeated_drawing_ids"], 1)
            self.assertEqual(totals["identical_content_under_other_ids"], 1)
            self.assertEqual(totals["door_instances_counting_each_byte_digest_once"], 2)
            self.assertEqual(totals["drawings_without_labels"], 1)
            self.assertEqual(totals["labelled_drawings_without_counted_doors"], 1)
            self.assertEqual(totals["ungrouped_door_primitives"], 2)
            self.assertEqual(totals["conflicting_door_instances"], 2)
            self.assertEqual(totals["door_instances"], dict(zip(batch.NAMES, [2, 0, 0, 0, 0, 2])))
            self.assertEqual(totals["door_primitives"]["single"], 6)

    def test_conflicting_member_ids_and_wrong_selection(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "count.zip"
            write_archive(path, [("one/svg/a.svg", svg("<path/>")), ("two/svg/a.svg", svg("<circle/>"))])
            with self.assertRaisesRegex(ValueError, "conflicting bytes"):
                batch.run([path], "cadtransformer", {"svg"})
            with self.assertRaisesRegex(ValueError, "no SVG files"):
                batch.run([path], "cadtransformer", {"labels"})

    def test_remapped_labels_and_plain_svg_only(self):
        data = svg('<path semanticId="1" instanceId="8"/><ellipse semanticId="2" instanceId="9"/>'
                   '<path xmlns="foreign" semanticId="3" instanceId="10"/>')
        drawing, _digest = batch.read_drawing(io.BytesIO(data), 1)
        self.assertEqual(drawing.door_instances, {"single": 1, "double": 1})
        with self.assertRaisesRegex(ValueError, "document type"):
            batch.read_drawing(io.BytesIO(b'<!DOCTYPE svg>' + data), 1)
        with self.assertRaisesRegex(ValueError, "SVG root"):
            batch.read_drawing(io.BytesIO(b'<html/>'), 1)

    def test_split_local_drawing_ids_may_recur(self):
        with tempfile.TemporaryDirectory() as directory:
            train = Path(directory) / "train.zip"
            test = Path(directory) / "test.zip"
            write_archive(train, [("svg_gt/a.svg", svg('<path semanticId="1" instanceId="0"/>'))])
            write_archive(test, [("svg_gt/a.svg", svg('<path semanticId="2" instanceId="0"/>'))])
            report = batch.run([train, test], "cadtransformer", {"svg_gt"}, ["train", "test"])
            self.assertEqual(report["total"]["total_door_instances"], 2)
            with self.assertRaisesRegex(ValueError, "split name"):
                batch.run([train, test], "cadtransformer", {"svg_gt"}, ["train"])

    def test_source_tar_root_skips_previews(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "train-00.tar.xz"
            door = svg('<path semantic-id="3" instance-id="7"/>')
            write_archive(path, [("./0001.svg", door), ("0002.svg", door), ("coco_vis/0001.svg", door)])
            result = batch.run([path], "source", {"."})["total"]
            self.assertEqual(result["svg_members"], 2)
            self.assertEqual(result["door_instances"]["single"], 2)
            self.assertEqual(result["door_instances_counting_each_byte_digest_once"], 1)


if __name__ == "__main__":
    unittest.main()
