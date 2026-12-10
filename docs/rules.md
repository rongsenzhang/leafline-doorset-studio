# How the doorset checks and estimate work

The sample pairs an invented West Wing schedule with a controlled-text specification. The drawing is W-101 revision B. Each opening has its own door ID. A visitor can change a source, rerun the checks and inspect the affected door. Quantities, dimensions, finishes, performance requirements and references in this job are illustrative. The rate entry fields accept visitor-supplied assumptions.

## Inputs and source matching

The CSV needs the nine named columns below, in any order. A header is required. Upper/lower case and surrounding whitespace in column names are ignored. The reader supports quoted commas, doubled quotes and multiline quoted cells. An incomplete or overlong row is held for correction. A broken quote or an unknown, missing or duplicate header stops the schedule import.

| Column | Meaning and accepted form |
| --- | --- |
| id | Drawing opening identifier such as D01. The identifier starts with a letter and includes a digit. Letters, digits, underscores and hyphens are supported. Matching ignores case and preserves punctuation. D01 and D-01 refer to distinct openings. |
| location | Room name or location as supplied. Spaces and case are normalised for the comparison. |
| quantity | Positive whole number of units represented by the schedule line. Repeating an identifier on two lines creates a duplicate hold. |
| width, height | Positive whole-number dimensions in millimetres. The optional suffix is mm. The source pack must use the same dimensional basis on both documents. |
| fire | The fixture vocabulary accepts FD30, FD60, FD90 and FD120, each with optional S. The entire token must agree across sources. Other claims go to technical review. |
| acoustic | A positive whole-number acoustic requirement in dB, optionally followed by dB. The fixture assumes a common measurement basis. Project standards, test configuration and the relevant acoustic descriptor need separate confirmation. |
| finish | Requested finish, compared as text after normalising case and spacing. |
| evidence | A source-document identifier of 2–80 characters with a digit, beginning with a letter or digit. Periods, underscores, slashes, hash marks and hyphens are supported. A reference such as TRAIN-E01 only gives a reviewer something to look up. The TRAIN entries are invented exercise identifiers. |

In field-list mode, each nonblank specification line begins with the door ID and a colon. Semicolons separate field declarations, and a final full stop is optional. A field can be written as a key and value, key equals value, or key followed by a colon and value. For example:

```text
D01: Fire FD30S; acoustic 32 dB; width 926 mm; height 2040 mm; finish Oak veneer; evidence TRAIN-E01.
```

This controlled language accepts the eight non-ID schedule fields listed above. Quoting or importing arbitrary architect's prose needs a separate extraction stage. Unrecognised clauses on a matched line hold that door. A line the parser cannot attach to an ID remains in the pack's unmatched list, with its source text and line number. The parser keeps both physical schedule and specification line numbers and every matched specification statement.

## Supported English sentences

The optional sentence reader accepts one assertion per line. Call `parsePack(csv, text, {naturalEnglish: true})` to enable these sentence forms alongside field lists. The bundled [English enquiry](../site/sample/enquiry.txt) can replace the field-list specification in the West Wing exercise. It yields the same four row outcomes. The original specification remains available for comparison.

| Accepted wording | Extracted fields |
| --- | --- |
| Door D02 requires FD60S and an acoustic rating of 35 dB. | Fire and acoustic. The acoustic clause can be omitted. The fire clause can also read “requires a fire rating of FD60S”. |
| Door D02 is specified as FD60S with an acoustic rating of 35 dB. | Fire and acoustic. The acoustic clause can be omitted. |
| Door D02 has nominal dimensions of 926 × 2040 mm. | Nominal width 926 mm and height 2040 mm. The separator can be x, × or by. The mm unit is mandatory. |

The evidence record stores the entire original line, its physical line number, the parser used and the matching source excerpt for each field. A statement that combines alternatives, negation, multiple openings, unknown units, additional conditions or unsupported wording stays in the unresolved list. A recognisable opening receives a review issue. The parser discards every field from that sentence, even if a prefix looks valid. A fire token retains its smoke suffix. Minute-based descriptions, tolerance ranges and test standards need human interpretation. In the alternate sample, D02's source conflict is on schedule line 3 and English specification line 3.

## When a reviewer sees a hold

| Condition | Result |
| --- | --- |
| Missing or unsupported schedule value | The relevant field is held, even when the specification suggests a value. The visitor can repair the source and run the comparison again. |
| No matching specification, or missing fire or acoustic requirement in the specification | The opening requires confirmation. Zero, TBC, a blank and an unknown performance token cannot become a verified performance requirement. |
| Different values for the same field across two sources | The issue contains both values and both line numbers. The system cannot choose which source governs. |
| A field appears twice on one specification line, or two specification lines disagree | A review issue preserves the ambiguous input. Consistent declarations on separate lines can corroborate the same field. |
| Duplicate schedule ID | All rows with that ID are held so the same opening cannot be silently priced twice. |
| Unrecognised specification line or ID absent from schedule | A pack-level exception identifies the source text and line. Account for the outstanding scope before treating the whole pack as resolved. |
| No issues | The scheduled values satisfy this demonstration's completeness and consistency rules. A right to manufacture, test report scope and actual fire/acoustic performance still require competent review of the assembly. |

The owner label suggests which team might resolve a question. It is an illustrative allocation for the exercise. The real project would agree the authority to approve scope, product evidence, rates, commercial release and production release with the partners.

## Cost calculation

The visitor supplies six inputs. Leaf, frame and hardware are unit prices in GBP. Hours is labour hours per doorset, hourly is the GBP labour rate, and markup is a percentage of direct cost. A markup value of 15 adds 15% of cost. Direct cost includes only the three entered material categories and labour. The total is calculated for the entire quoted quantity in the row. VAT, delivery and other allowances fall outside this exercise.

1. Multiply the sum of the three material rates by the quantity.
2. Multiply quantity by labour hours per door and by hourly rate. Round the line labour amount to the nearest penny, with halves rounded up.
3. Add line materials and line labour to obtain direct cost.
4. Apply the markup percentage to direct cost and round that amount to the penny. Add markup to cost for the line total.

All six inputs must be explicit non-negative amounts, with at most two decimal places. A blank leaves the price unavailable. A deliberately entered zero is accepted. Arithmetic uses integers until the GBP display values are returned. For example, two units at £100 leaf, £40 frame and £15 hardware, with 1.75 hours at £25 and 10% markup, give £310.00 materials, £87.50 labour, £397.50 cost and £437.25 including markup. These numbers illustrate arithmetic only.

The calculation function prices the quantity and rate basis it receives. Callers use the separate reconciliation results to decide whether a calculated line can be included in a draft. Held openings must remain identifiable in any handover. [Engine](../site/engine.mjs) · [Regression tests](../tests/engine.test.mjs) · [Sample schedule](../site/sample/schedule.csv) · [Sample specification](../site/sample/specification.txt)
