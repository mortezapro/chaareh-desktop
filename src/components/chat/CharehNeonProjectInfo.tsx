import React from "react";
import { CustomTagState } from "./stateTypes";
import { CharehDbProjectInfo } from "./CharehDbProjectInfo";

interface charehNeonProjectInfoProps {
  node: {
    properties: {
      state?: CustomTagState;
    };
  };
  children: React.ReactNode;
}

export function CharehNeonProjectInfo(props: charehNeonProjectInfoProps) {
  return <CharehDbProjectInfo provider="Neon" {...props} />;
}
