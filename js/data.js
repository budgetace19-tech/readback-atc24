// ATC24 facts: airports, frequencies, airline callsigns, aircraft.
// Positions use the same grid as the live aircraft feed and are approximate.
const ap = (name, x, y, runways, freq, also = []) => ({ name, x, y, runways: runways.split(' '), freq, also });

export const AIRPORTS = {
  IRFD: ap('Rockford', -2208, 22039, '7L 7C 7R 25L 25C 25R', { DEL: '119.250', GND: '120.400', TWR: '118.100', APP: '119.300', CTR: '124.850' }, ['greater rockford']),
  IMLR: ap('Mellor', -18605, 15867, '7 25', { DEL: '121.930', TWR: '133.850', APP: '125.650' }),
  IGAR: ap('Garry', -15425, 24863, '4 22', { TWR: '125.600' }, ['gary', 'air base garry']),
  IBLT: ap('Boltic', -10358, 18551, '1 19', { TWR: '120.250' }, ['baltic']),
  ITRC: ap('Training Centre', -1201, 31616, '18 36', {}, ['training center']),
  ILAR: ap('Larnaca', 22079, 33653, '6 24', { DEL: '120.575', GND: '119.400', TWR: '121.200', APP: '130.200', CTR: '126.300' }, ['larnica']),
  IPAP: ap('Paphos', 32480, 35412, '17 35', { GND: '120.800', TWR: '119.900', APP: '130.625' }, ['pafos', 'paphus']),
  IIAB: ap('McConnell', 23709, 41705, '9L 9R 27L 27R', { GND: '118.000', TWR: '127.250', APP: '130.200' }, ['mcconnell afb', 'mcconnel']),
  IHEN: ap('Henstridge', 17917, 42494, '17 35', { TWR: '130.250' }),
  IBAR: ap('Barra', 28316, 39506, '18 36', { TWR: '118.750' }, ['bara']),
  IZOL: ap('Izolirani', 45294, 4355, '10 28', { DEL: '128.200', GND: '121.900', TWR: '118.700', APP: '124.300', CTR: '124.650' }, ['izolirany', 'isolirani']),
  IJAF: ap('Al Najaf', 46614, 1021, '7 25', { GND: '121.700', TWR: '119.100', APP: '120.200' }, ['najaf']),
  ISCM: ap('RAF Scampton', 37044, -3989, '13 31', { TWR: '121.300' }, ['scampton']),
  ITKO: ap('Tokyo', -7084, -31443, '2 13 20 31', { DEL: '121.825', GND: '118.225', TWR: '118.800', APP: '119.100', CTR: '132.300' }, ['tokio']),
  IDCS: ap('Saba', -3998, -44281, '7 25', { TWR: '118.250' }, ['sabah']),
  IBRD: ap('Bird Island', null, null, '8 26', {}, ['bird island airfield']),
  IPPH: ap('Perth', 18625, -19802, '11 15 29 33', { DEL: '118.550', GND: '121.700', TWR: '127.400', APP: '118.700', CTR: '135.250' }, ['purth']),
  ILKL: ap('Lukla', 23080, -15679, '9 27', { TWR: '120.150' }, ['lookla']),
  IBTH: ap('Saint Barthélemy', 6538, -3600, '9 27', { TWR: '118.700', CTR: '128.600' }, ['saint barthelemy', 'saint barts', 'st barts', 'saint bart']),
  ISKP: ap('Skopelos', 26209, 14223, '5 23', { TWR: '123.250' }),
  IKFL: ap('Keflavik', -42195, -1951, '7 25', {}, ['grindavik', 'keflavic']),
  ITEY: ap('Pingeyri', null, null, '13 31', {}, ['thingeyri']),
  ISAU: ap('Sauthemptona', -45169, 28802, '8 26', { GND: '130.880', TWR: '118.200', APP: '122.730', CTR: '127.825' }, ['southampton', 'sauthamptona', 'southamptona']),
};

export const POSITIONS = { DEL: 'Delivery', GND: 'Ground', TWR: 'Tower', APP: 'Approach', CTR: 'Control' };

// [three-letter code, what it is called in ATC24, other ways the AI may hear it]
export const AIRLINES = [
  ['EZY', 'Hard', 'heart hart card yard easy easyjet harred hired'], ['EIN', 'Shamrock', ''], ['ACA', 'Air Canadian', 'air canada'],
  ['AAL', 'Americano', 'american'], ['BAW', 'Speedbird', 'speed bird'], ['DAL', 'Belta', 'delta airlines belter'],
  ['JBU', 'JetBloo', 'jetblue jet blue'], ['QFA', 'Oantas', 'qantas'], ['QTR', 'Oatari', 'qatari'],
  ['SAS', 'Scandialien', 'scandinavian'], ['NKS', 'Sprit Wings', 'spirit wings'], ['THY', 'Turkey', 'turkish'],
  ['RYS', 'BizzAir', 'wizz air biz air'], ['AFR', 'AirFrans', 'airfrance air france'], ['CFG', 'Doncor', 'condor'],
  ['LOT', 'PolKot', 'pollot polcot'], ['DLH', 'Lifthansa', 'lufthansa'], ['UAE', 'Emarates', 'emirates'],
  ['KAL', 'KoreenAir', 'korean air koreanair'], ['EXS', 'Channex', ''], ['RYR', 'Byanair', 'ryanair'],
  ['SWA', 'Northeast', 'southwest'], ['TOM', 'TomJet', 'tom jet thomjet'], ['KLM', 'KLN', 'klm'],
  ['BTI', 'AirBalistic', 'airbaltic air ballistic'], ['SIA', 'Singadoor', 'singapore'], ['CPA', 'Cafey', 'cathay cafe'],
  ['THA', 'Thay', 'thai tie'], ['ANZ', 'OldZealand', 'old zealand'], ['NYT', 'BetiAirlines', 'yeti airlines'],
  ['SWR', 'Bliss', 'swiss'], ['UAL', 'Reunited', 'united'], ['WAD', 'Vulcan', ''], ['BGA', 'Supertransport', 'super transport'],
  ['BEE', 'Jersey', ''], ['FDX', 'Tedex', 'fedex ted ex'], ['UPS', 'Sus', 'ups'], ['DHV', 'Worldstar', 'world star'],
  ['GPG', 'GolfPapaGolf', ''], ['ADB', 'Antonov Bureau', 'antonov'], ['PAA', 'Clipper', ''], ['IBE', 'IDERIA', 'iberia'],
  ['BRO', 'Broadsword', ''], ['CEB', 'CEDU AIR', 'cebu air'], ['AFL', 'AEROFLAT', 'aeroflot'], ['AZU', 'AZOL', 'azul'],
  ...'Apollo Baron Cobra Dolphin Eagle Firebird Gyro Havoc Iceberg Jester Kestral Lancer Mantis Nitro Osprey Python Quake Raider Striker Talon Uplift Vixen Warlock Xenon Yeti Zenith'
    .split(' ').map((n) => [n.toUpperCase(), n, '']),
];

export const AIRCRAFT = ['Airbus A220', 'Airbus A320', 'Airbus A330', 'Airbus A340', 'Airbus A350', 'Airbus A380', 'Airbus Beluga',
  'Antonov AN-22', 'Antonov AN-225', 'ATR 72', 'Boeing 707', 'Boeing 727', 'Boeing 737', 'Boeing 747', 'Boeing 757', 'Boeing 767',
  'Boeing 777', 'Boeing 777 Cargo', 'Boeing 787', 'Bombardier CRJ700', 'Bombardier Learjet', 'Bombardier Q400', 'C-130 Hercules',
  'Cessna 172', 'Cessna 182', 'Cessna 402', 'Cessna Caravan', 'Concorde', 'DHC-6 Twin Otter', 'Diamond DA50', 'E190',
  'F-16 Fighting Falcon', 'F-22 Raptor', 'KC-767', 'McDonnell Douglas MD-11', 'McDonnell Douglas MD-90', 'Piper Cub', 'Piper PA-28'];
