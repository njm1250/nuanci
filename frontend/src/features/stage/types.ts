export type SetId = "dining" | "office" | "cafe" | "living" | "street" | "park" | "elevator" | "store" | "karaoke" | "gym" | "freezer" | "sleephall" | "room" | "plane" | "subway" | "classroom" | "clinic" | "pharmacy" | "bunsik" | "salon" | "boutique" | "market" | "studio";
export type PropId = "blaster" | "phone" | "card" | "pudding" | "bag" | "mic" | "flowers" | "umbrella" | "coffee" | "cake" | "fish" | "gift" | "trophy" | "bill" | "cheque" | "clipboard" | "pillow" | "alarm" | "clip" | "pen" | "camera" | "key" | "cash";
export type Time = "day" | "evening";
export type CastId = "me" | "meGirl" | "sam" | "alex" | "barista" | "jordan" | "mochi" | "bori" | "boss" | "kong" | "max" | "mc" | "mom" | "snoozy" | "grandpa" | "raj";

// 주인공. 사용자가 아지트에서 고른 모습으로 모든 장면에 나온다
export type Hero = "boy" | "girl";

// 주인공이 쓰는 꾸미기 아이템. 장면 내용에는 영향이 없고 겉모습만 바꾼다
// 앞의 9개가 지금 주는 아이템(도트 주인공용으로 다시 그림). cap~badge는 옛 아이템이라 무대 대체 그림(wear.tsx)과 옛 저장값을 읽을 때만 쓴다
export type AccessoryId =
  | "ribbon"
  | "heart-glasses"
  | "earmuffs"
  | "chick-nest"
  | "bear-beanie"
  | "reindeer"
  | "sheep-towel"
  | "pearl-pins"
  | "cup-noodle"
  | "cap"
  | "glasses"
  | "headphones"
  | "crown"
  | "beanie"
  | "cat-ears"
  | "flower"
  | "sunglasses"
  | "scarf"
  | "bowtie"
  | "badge"
  | "hair-1"
  | "hair-2"
  | "hair-3"
  | "hair-4"
  | "hair-5"
  | "hair-6";

// 쓰고 있는 아이템과 얻을 때 고른 색. 색이 없으면 아이템 기본색
export type Worn = { id: AccessoryId; color?: string };

// 무대에 붙이는 소품 스티커(decor.tsx). 벽 소품은 (x, y)가 가운데, 바닥·가구 위 소품은 밑면 가운데다
export type DecorId =
  | "fridge"
  | "postit"
  | "calendar"
  | "picture"
  | "poster"
  | "whiteboard"
  | "menu"
  | "notice"
  | "aircon"
  | "multitap"
  | "cabinet"
  | "rice-cooker"
  | "shopping-bag"
  | "soju"
  | "cup-ramen"
  | "parcel"
  | "umbrella-stand"
  | "fan"
  | "tissue"
  | "mug"
  | "papers"
  | "slippers"
  | "tambourine"
  | "mochi"
  | "pudding"
  | "contest-poster"
  | "bill-pile"
  | "ice-block"
  | "snow-pile"
  | "xmas-tree"
  | "wreath"
  | "xmas-garland"
  | "thermometer"
  | "tripod-cam"
  | "ring-light"
  | "massage-chair"
  | "scooter"
  | "junk-box"
  | "sale-sign"
  | "trade-sign";

export type Decor = { id: DecorId; x: number; y?: number; z?: number };

export type StageSpec = {
  set: SetId;
  hero?: Hero;
  wear?: Worn[];
  // 주인공 머리색 id(stage/hair.ts의 HAIR_COLORS). 없으면 그림의 기본 머리색
  hairColor?: string | null;
  time: Time;
  partner: CastId;
  flags?: string[];
  // 세트 기본 소품 위에 이 장면에만 더 붙이는 소품. 기본 소품을 빼려면 flags에 "bare"를 넣는다
  decor?: Decor[];
};

export type Placement = {
  x: number;
  z?: number;
  facing: number;
  posture: "sit" | "stand";
};

export type Look = {
  shirt: string;
  hair: string;
  hairStyle: "short" | "bun" | "curly" | "cap" | "long" | "none" | "bob" | "twintail" | "ribbon" | "spacebuns" | "sidepony" | "wave" | "fluffy" | "mash" | "part" | "perm" | "spiky" | "wolf" | "pomp";
  /* 주인공이면 어느 쪽인지. 머리 아이템의 모습을 정한다 */
  hero?: Hero;
  glasses?: boolean;
  apron?: string;
  tie?: string;
  // 어깨와 팔이 큰 몸짱 체형. 소매 없는 옷이라 팔은 피부색으로 그린다
  muscle?: boolean;
  wear?: Worn[];
  // 동물 캐릭터: 털색이 피부를 대신하고, 귀·꼬리·볼터치가 붙고, 머리가 커서 더 귀엽게 보인다
  // 사람 피부색. 없으면 기본 피부색
  skin?: string;
  animal?: { kind: "cat" | "bear" | "dog"; fur: string; inner: string };
};
