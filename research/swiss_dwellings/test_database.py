import io
from pathlib import Path
import sqlite3
import tempfile
import unittest
from zipfile import ZipFile

from database import build, import_table, verify_table, PREFIX


class FullDatabaseTest(unittest.TestCase):
    def test_cell_contents_and_record_number_survive_import(self):
        blob = io.BytesIO()
        with ZipFile(blob, "w") as archive:
            archive.writestr(PREFIX + "locations.csv",
                             'building_id,label,empty,raw_number\r\n007,"first,\nnext",,3.00\r\n')
        db = sqlite3.connect(":memory:")
        try:
            db.execute("CREATE TABLE source_files (table_name, member, records, source_columns)")
            with ZipFile(blob) as archive:
                self.assertEqual(import_table(db, archive, "locations"), 1)
                self.assertEqual(verify_table(db, archive, "locations"), 1)
            self.assertEqual(db.execute("SELECT * FROM locations").fetchone(),
                             (2, "007", "first,\nnext", "", "3.00"))
            self.assertEqual(db.execute("SELECT records,source_columns FROM source_files").fetchone(), (1, 4))
            db.execute("UPDATE locations SET raw_number='3'")
            with ZipFile(blob) as archive, self.assertRaisesRegex(ValueError, "record 2"):
                verify_table(db, archive, "locations")
        finally:
            db.close()

    def test_invalid_archive_or_existing_output_preserves_destination(self):
        with tempfile.TemporaryDirectory() as tmp:
            archive, output = Path(tmp) / "wrong.zip", Path(tmp) / "result.sqlite"
            archive.write_bytes(b"changed")
            with self.assertRaises(ValueError):
                build(archive, output)
            self.assertFalse(output.exists())
            output.write_bytes(b"prior database")
            with self.assertRaises(FileExistsError):
                build(archive, output)
            self.assertEqual(output.read_bytes(), b"prior database")
