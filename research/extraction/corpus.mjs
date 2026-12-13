// Original, fictional UK-style clauses. The complete accepted spans and contexts
// are specified here before collection. No visitor excerpts enter the corpus.
const requested = (field, ...quotes) => ({field, context: 'requested', quotes});
const uncertain = (field, ...quotes) => ({field, context: 'uncertain', quotes});
const superseded = (field, ...quotes) => ({field, context: 'superseded', quotes});

export const fields = ['opening', 'fire', 'acoustic', 'dimensions', 'quantity', 'finish'];
export const contexts = ['requested', 'superseded', 'uncertain'];

export const corpus = [
  {
    id: 'E01', title: 'School corridor · current schedule',
    text: 'L20 / Internal doorsets. Please supply door D21 to FD30S with oak veneer. Quantity 3. Provide 926 × 2040 mm leaves with Rw 35 dB.',
    labels: [
      requested('opening', 'D21', 'door D21'), requested('fire', 'FD30S'),
      requested('finish', 'oak veneer'), requested('quantity', 'Quantity 3'),
      requested('dimensions', '926 × 2040 mm'), requested('acoustic', 'Rw 35 dB', '35 dB')
    ]
  },
  {
    id: 'E02', title: 'Music room · multiline brief',
    text: 'Room data sheet / music practice\nSpecify DR-104 to FD60S.\nProvide 42 dB Rw.\nSupply two doorsets in ash veneer.',
    labels: [
      requested('opening', 'DR-104'), requested('fire', 'FD60S'),
      requested('acoustic', '42 dB Rw', '42 dB'), requested('quantity', 'two doorsets'),
      requested('finish', 'ash veneer')
    ]
  },
  {
    id: 'E03', title: 'Revised fire rating',
    text: 'For the science wing, the superseded schedule required FD30. The revised instruction requires FD60S for door D42.',
    labels: [
      superseded('fire', 'FD30'), requested('fire', 'FD60S'), requested('opening', 'door D42', 'D42')
    ]
  },
  {
    id: 'E04', title: 'Conflicting schedule and specification',
    text: 'The door schedule requires FD30S. The project specification requires FD60S for the same opening. Clarification outstanding.',
    labels: [uncertain('fire', 'FD30S'), uncertain('fire', 'FD60S')]
  },
  {
    id: 'E05', title: 'Unresolved acoustic and fire targets',
    text: 'Fire rating TBC. Acoustic target is still awaiting confirmation. Hold pricing until the architect replies.',
    labels: [
      uncertain('fire', 'Fire rating TBC'),
      uncertain('acoustic', 'Acoustic target is still awaiting confirmation')
    ]
  },
  {
    id: 'E06', title: 'Mixed metres and millimetres',
    text: 'Please price opening D56. Supply 0.926 m × 2040 mm leaves with a factory-primed finish. The acoustic target is 33 dB.',
    labels: [
      requested('opening', 'D56', 'opening D56'), requested('dimensions', '0.926 m × 2040 mm'),
      requested('finish', 'factory-primed'), requested('acoustic', '33 dB')
    ]
  },
  {
    id: 'E07', title: 'Conditional alternative',
    text: 'Could the contractor supply FD90S with walnut veneer if the change is approved? The change is awaiting confirmation.',
    labels: [uncertain('fire', 'FD90S'), uncertain('finish', 'walnut veneer')]
  },
  {
    id: 'E08', title: 'Withdrawn finish and new quantity',
    text: 'The previous finish was white laminate. Please use black HPL for D80. Qty: 4.',
    labels: [
      superseded('finish', 'white laminate'), requested('finish', 'black HPL'),
      requested('opening', 'D80'), requested('quantity', 'Qty: 4')
    ]
  },
  {
    id: 'E09', title: 'Floor-based project mark',
    text: 'Please price door L1-04 to FD30S and supply 826mm x 2040mm leaves. Provide an oak veneer finish.',
    labels: [
      requested('opening', 'L1-04', 'door L1-04'), requested('fire', 'FD30S'),
      requested('dimensions', '826mm x 2040mm'), requested('finish', 'oak veneer')
    ]
  },
  {
    id: 'E10', title: 'Space and decimal notation',
    text: 'Classroom instruction. Supply DR_17 at FD 60 S. Provide Rw 37.5 dB. Specify 1026 x 2100 mm.',
    labels: [
      requested('opening', 'DR_17'), requested('fire', 'FD 60 S'),
      requested('acoustic', 'Rw 37.5 dB', '37.5 dB'), requested('dimensions', '1026 x 2100 mm')
    ]
  },
  {
    id: 'E11', title: 'Explicitly excluded ratings',
    text: 'Do not price FD60S for this room. FD30S is also excluded until the brief is agreed.',
    labels: [uncertain('fire', 'FD60S'), uncertain('fire', 'FD30S')]
  },
  {
    id: 'E12', title: 'Programme note · no door data',
    text: 'Issue the revised minutes on 14 May. The meeting will start at 10:30 in classroom 4.',
    labels: []
  },
  {
    id: 'E13', title: 'Competing acoustic targets',
    text: 'The room sheet requests 35 dB Rw. The current door schedule requests 40 dB Rw for that opening. The discrepancy is unresolved.',
    labels: [uncertain('acoustic', '35 dB Rw', '35 dB'), uncertain('acoustic', '40 dB Rw', '40 dB')]
  },
  {
    id: 'E14', title: 'Repeated fire code · unresolved instruction',
    text: 'Is FD30S still required? The note also says FD30S but the updated drawing is pending.',
    labels: [
      {...uncertain('fire', 'FD30S'), occurrence: 0},
      {...uncertain('fire', 'FD30S'), occurrence: 1}
    ]
  },
  {
    id: 'E15', title: 'Quantities and separated dimensions',
    text: 'Supply three doorsets for opening D-110. Required size 926 mm × 2110 mm. Specify paint-grade leaves.',
    labels: [
      requested('quantity', 'three doorsets'), requested('opening', 'D-110', 'opening D-110'),
      requested('dimensions', '926 mm × 2110 mm'), requested('finish', 'paint-grade')
    ]
  },
  {
    id: 'E16', title: 'Room acoustics · no doorset requirement',
    text: 'In the classroom, the ventilation system produces 38 dB during the test. This note concerns the fan only.',
    labels: []
  },
  {
    id: 'E17', title: 'Client variation · unrelated deadline',
    text: 'Variation 06, return by 17:00. Please supply D07A to FD60 with natural oak veneer. Provide 36 dB Rw. Quantity of 2.',
    labels: [
      requested('opening', 'D07A'), requested('fire', 'FD60'),
      requested('finish', 'natural oak veneer'), requested('acoustic', '36 dB Rw', '36 dB'),
      requested('quantity', 'Quantity of 2')
    ]
  },
  {
    id: 'E18', title: 'Unresolved alternatives and metric size',
    text: 'Quote ref 42. Would either FD30 or FD60 be acceptable? The provisional 0.9 m x 2.1 m dimensions are subject to survey.',
    labels: [
      uncertain('fire', 'FD30'), uncertain('fire', 'FD60'), uncertain('dimensions', '0.9 m x 2.1 m')
    ]
  }
];

export function prepareCorpus() {
  return corpus.map(({labels, ...sample}) => {
    const gold = labels.map(({field, context, quotes, occurrence}) => {
      const allowed = quotes.map(quote => {
        const start = occurrence === 1 ? sample.text.lastIndexOf(quote) : sample.text.indexOf(quote);
        const repeated = sample.text.indexOf(quote) !== sample.text.lastIndexOf(quote);
        if (start < 0 || repeated !== Number.isInteger(occurrence)) {
          throw Error('Ambiguous or missing label on ' + sample.id);
        }
        return {quote, start, end: start + quote.length};
      });
      return {field, context, allowed};
    });
    return {...sample, gold};
  });
}
