import Slider from "@mui/material/Slider";

import FastForward from "@mui/icons-material/FastForward";
import FastRewind from "@mui/icons-material/FastRewind";
import Pause from "@mui/icons-material/Pause";
import PlayArrow from "@mui/icons-material/PlayArrow";
import VolumeUp from "@mui/icons-material/VolumeUp";
import VolumeOff from "@mui/icons-material/VolumeOff";
import FullscreenIcon from "@mui/icons-material/Fullscreen";
import FullscreenExitIcon from "@mui/icons-material/FullscreenExit";
import SyncIcon from "@mui/icons-material/Sync";

import styles from "@/styles/Control.module.css";
import { FocusContext } from "@/tv/navigation";
import useTvFocusable from "@/tv/useTvFocusable";

export const PLAY_FOCUS_KEY = "PLAYER_PLAY";

// An overlay icon button that a remote can focus; Enter clicks it.
function IconButton({ focusKey, label, onClick, children }) {
  const { ref } = useTvFocusable({ focusKey });
  return (
    <div ref={ref} className={styles.icon__btn} role="button" aria-label={label} onClick={onClick}>
      {children}
    </div>
  );
}

// A slider a remote can drive: left/right call `onStep(-1 | 1)` instead of moving focus,
// up/down navigate away as usual. With `focusable={false}` the remote skips it (mouse only).
function RemoteSlider({ focusKey, focusable = true, onStep, sx, ...sliderProps }) {
  const { ref } = useTvFocusable({
    focusKey,
    focusable,
    onEnterPress: () => {},
    onArrowPress: (direction) => {
      if (direction === "left" || direction === "right") {
        onStep(direction === "left" ? -1 : 1);
        return false;
      }
      return true;
    },
  });
  return <Slider ref={ref} sx={{ color: "#D97777", ...sx }} {...sliderProps} />;
}

const Control = ({
  visible,
  onPlayPause,
  playing,
  onRewind,
  onForward,
  played,
  onSeek,
  onSeekMouseUp,
  onSeekStep,
  onVolumeChangeHandler,
  onVolumeSeekUp,
  volume,
  mute,
  onMute,
  duration,
  currentTime,
  onMouseSeekDown,
  fullScreen,
  handleClickFullscreen,
  onSync,
}) => {
  // Container: remembers the last focused control, and enters on Play the first time.
  const { ref, focusKey } = useTvFocusable({
    focusKey: "PLAYER_CONTROLS",
    saveLastFocusedChild: true,
    preferredChildFocusKey: PLAY_FOCUS_KEY,
  });

  return (
    <FocusContext.Provider value={focusKey}>
      <div
        className={styles.control_Container}
        ref={ref}
        style={{ visibility: visible ? "visible" : "hidden" }}
      >
        <div className={styles.top_container}>
          <h2>Filmingo</h2>
        </div>
        <div className={styles.mid__container}>
          <div className={styles.fast__rewind} onDoubleClick={onRewind}>
            <IconButton focusKey="PLAYER_REWIND" label="Rewind 5 seconds" onClick={onRewind}>
              <FastRewind fontSize="medium" />
            </IconButton>
          </div>

          <IconButton focusKey={PLAY_FOCUS_KEY} label={playing ? "Pause" : "Play"} onClick={onPlayPause}>
            {playing ? <Pause fontSize="large" /> : <PlayArrow fontSize="large" />}
          </IconButton>

          <div className={styles.fast__forward} onDoubleClick={onForward}>
            <IconButton focusKey="PLAYER_FORWARD" label="Forward 10 seconds" onClick={onForward}>
              <FastForward fontSize="medium" />
            </IconButton>
          </div>
        </div>
        <div className={styles.bottom__container}>
          <div className={styles.slider__container}>
            <RemoteSlider
              focusKey="PLAYER_SEEK"
              aria-label="Seek"
              min={0}
              max={100}
              value={played * 100}
              onChange={onSeek}
              onChangeCommitted={onSeekMouseUp}
              onMouseDown={onMouseSeekDown}
              onStep={onSeekStep}
            />
          </div>
          <div className={styles.control__box}>
            <div className={styles.inner__controls}>
              <IconButton focusKey="PLAYER_PLAY_SMALL" label={playing ? "Pause" : "Play"} onClick={onPlayPause}>
                {playing ? <Pause fontSize="medium" /> : <PlayArrow fontSize="medium" />}
              </IconButton>

              <IconButton focusKey="PLAYER_SYNC" label="Sync everyone to my time" onClick={onSync}>
                <SyncIcon fontSize="medium" />
              </IconButton>

              <IconButton focusKey="PLAYER_MUTE" label={mute ? "Unmute" : "Mute"} onClick={onMute}>
                {mute ? <VolumeOff fontSize="medium" /> : <VolumeUp fontSize="medium" />}
              </IconButton>

              {/* Not remote-focusable: it would trap left/right in this row, and TV remotes
                  have their own volume buttons. Mute stays reachable. */}
              <RemoteSlider
                focusKey="PLAYER_VOLUME"
                focusable={false}
                aria-label="Volume"
                sx={{ display: { xs: "none", md: "block" }, width: "5rem" }}
                onChange={onVolumeChangeHandler}
                value={volume * 100}
                onChangeCommitted={onVolumeSeekUp}
              />
              <span className={styles.span}>
                {currentTime} : {duration}
              </span>
            </div>
            <IconButton
              focusKey="PLAYER_FULLSCREEN"
              label={fullScreen ? "Exit full screen" : "Full screen"}
              onClick={handleClickFullscreen}
            >
              {fullScreen ? <FullscreenExitIcon fontSize="medium" /> : <FullscreenIcon fontSize="medium" />}
            </IconButton>
          </div>
        </div>
      </div>
    </FocusContext.Provider>
  );
};

export default Control;
