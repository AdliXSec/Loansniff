// Pen drawings in the margins, only decoration.
const SPARK = 'M20 2V14M20 26V38M2 20H14M26 20H38M8 8L15 15M25 25L32 32M32 8L25 15M15 25L8 32';
const STAR = 'M20 2C21 14 26 19 38 20C26 21 21 26 20 38C19 26 14 21 2 20C14 19 19 14 20 2Z';
const HEART = 'M20 35C4 24 1 14 7 8C12 3 18 6 20 13C22 5 30 2 35 8C40 15 33 26 20 35Z';
const LOOP = 'M2 30C10 4 24 4 22 18C20 32 8 28 14 18C20 8 34 8 38 22';

const Doodle = ({ d, className }) => <svg className={className} viewBox="-2 -2 44 44"><path d={d} /></svg>;

export default function Doodles() {
  return (
    <div className="doodles" aria-hidden="true">
      <Doodle d={SPARK} className="d1" />
      <Doodle d={HEART} className="d2" />
      <Doodle d={LOOP} className="d3" />
      <Doodle d={STAR} className="d4" />
      <Doodle d={LOOP} className="d5" />
      <Doodle d={STAR} className="d6" />
    </div>
  );
}
