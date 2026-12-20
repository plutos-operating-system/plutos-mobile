// Small line icons on a 24 grid. They are decoration: the control around each
// one carries the words.
import React from "react";
import Svg, { Circle, Path } from "react-native-svg";

type P = { size?: number; color: string };

function Line({ size = 20, color, width = 2, children }: P & { width?: number; children: React.ReactNode }) {
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={width}
      strokeLinecap="round"
      strokeLinejoin="round"
      accessible={false}
      importantForAccessibility="no-hide-descendants"
    >
      {children}
    </Svg>
  );
}

export const IconUp = (p: P) => (
  <Line {...p}>
    <Path d="M12 19V5M6 11l6-6 6 6" />
  </Line>
);
export const IconGo = (p: P) => (
  <Line size={18} {...p}>
    <Path d="M9 5.5l6.5 6.5L9 18.5" />
  </Line>
);
export const IconClose = (p: P) => (
  <Line {...p}>
    <Path d="M6 6l12 12M18 6L6 18" />
  </Line>
);
export const IconMore = ({ size = 22, color }: P) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill={color} accessible={false} importantForAccessibility="no-hide-descendants">
    <Circle cx="5" cy="12" r="1.9" />
    <Circle cx="12" cy="12" r="1.9" />
    <Circle cx="19" cy="12" r="1.9" />
  </Svg>
);
