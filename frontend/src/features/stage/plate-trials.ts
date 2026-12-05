// 장면 하나에만 쓰는 배경 시안: 장면 id → 그 장면 첫 상황의 세트·시간과 그때 쓸 배경 이름(bg/<이름>)
const PLATE_TRIALS: Record<string, { set: string; time: string; plate: string }> = {
  "first-upload": { set: "living", time: "day", plate: "first-upload-day-claude" },
};

export const trialPlate = (sceneId: string, stage: { set: string; time: string }) => {
  const t = PLATE_TRIALS[sceneId];
  return t && t.set === stage.set && t.time === stage.time ? t.plate : undefined;
};
