export type Flags = {
  gemini: {
    enabled: boolean;
    tools: boolean;
    allow4k: boolean;
    dailyLimitPerUser: number;
    monthlyLimitTotal: number;
  };
  liveAlbums: {
    enabled: boolean;
  };
  askPhotos: {
    enabled: boolean;
    trainedReader: boolean;
    places: boolean;
  };
  themedMemories: {
    enabled: boolean;
    topics: boolean;
    peopleAndCalendar: boolean;
  };
  creations: {
    enabled: boolean;
  };
  nudityFilter: {
    enabled: boolean;
  };
  captions: {
    enabled: boolean;
  };
  adjust: {
    enabled: boolean;
  };
  reduceNoise: {
    enabled: boolean;
  };
  storageSaver: {
    enabled: boolean;
  };
};

type Label = { section: string; title: string; subtitle: string };

export type Rule = ({ kind: "boolean" } | { kind: "int"; min: number; max: number }) & Label;

export type Setting = { key: string } & Rule;

export type FlagChange = { key: string; from: unknown; to: unknown };

export type FlagUpdate = { key: string; value: unknown };

export type StoredFlag = { key: string; value: string };

export type FlagsAndDefaults = { flags: Flags; defaults: Flags };
