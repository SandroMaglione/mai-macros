import Svg, { Path } from "react-native-svg";

export function MaiMark({
  colorValue,
  size,
}: {
  readonly colorValue: string;
  readonly size: number;
}) {
  return (
    <Svg height={size} viewBox="0 0 450 450" width={size}>
      <Path
        d="M0 192A96 96 0 0 1 96 96A10 10 0 0 1 106 106V354A96 96 0 0 1 10 450A10 10 0 0 1 0 440Z"
        fill={colorValue}
      />
      <Path
        d="M172 96A96 96 0 0 1 268 0A10 10 0 0 1 278 10V354A96 96 0 0 1 182 450A10 10 0 0 1 172 440Z"
        fill={colorValue}
      />
      <Path
        d="M344 268A96 96 0 0 1 440 172A10 10 0 0 1 450 182V354A96 96 0 0 1 354 450A10 10 0 0 1 344 440Z"
        fill={colorValue}
      />
    </Svg>
  );
}
