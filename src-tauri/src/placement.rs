//! Pure geometry helpers for TokPulse floating HUD placement, edge-docking, and resizing.

use crate::hud::DockEdge;

#[derive(Clone, Copy, Debug)]
pub struct Bounds {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct EdgeInsets {
    pub left: f64,
    pub right: f64,
}

pub fn point_in_rect(px: f64, py: f64, rx: f64, ry: f64, rw: f64, rh: f64, pad: f64) -> bool {
    px >= rx - pad && px <= rx + rw + pad && py >= ry - pad && py <= ry + rh + pad
}

pub fn clamp_position(work: Bounds, x: f64, y: f64, w: f64, h: f64) -> (i32, i32) {
    let max_x = (work.x + work.width - w).max(work.x);
    let max_y = (work.y + work.height - h).max(work.y);
    let cx = x.clamp(work.x, max_x).round() as i32;
    let cy = y.clamp(work.y, max_y).round() as i32;
    (cx, cy)
}

pub fn default_hud_position(work: Bounds, scale: f64, w: f64, h: f64) -> (i32, i32) {
    let margin = (40.0 * scale).round();
    let x = work.x + work.width - w - margin;
    let y = work.y + margin;
    clamp_position(work, x, y, w, h)
}

pub fn detect_dock_edge_with_insets(
    work: Bounds,
    x: f64,
    y: f64,
    w: f64,
    h: f64,
    threshold: f64,
    auto_dock: bool,
    insets: EdgeInsets,
) -> (DockEdge, i32, i32) {
    let (cx, cy) = clamp_position(work, x, y, w, h);
    if !auto_dock {
        return (DockEdge::None, cx, cy);
    }
    let dist_left = (cx as f64 - work.x).abs();
    let dist_right = ((work.x + work.width) - (cx as f64 + w)).abs();
    let dist_top = (cy as f64 - work.y).abs();

    let eff_left = (dist_left - insets.left.max(0.0)).max(0.0);
    let eff_right = (dist_right - insets.right.max(0.0)).max(0.0);
    let eff_top = dist_top;

    let min_eff = eff_left.min(eff_right).min(eff_top);
    if min_eff > threshold {
        return (DockEdge::None, cx, cy);
    }
    if (min_eff - eff_left).abs() < 0.5 {
        (DockEdge::Left, work.x.round() as i32, cy)
    } else if (min_eff - eff_right).abs() < 0.5 {
        let rx = (work.x + work.width - w).max(work.x).round() as i32;
        (DockEdge::Right, rx, cy)
    } else {
        (DockEdge::Top, cx, work.y.round() as i32)
    }
}

#[allow(dead_code)]
pub fn detect_dock_edge(
    work: Bounds,
    x: f64,
    y: f64,
    w: f64,
    h: f64,
    threshold: f64,
    auto_dock: bool,
) -> (DockEdge, i32, i32) {
    detect_dock_edge_with_insets(work, x, y, w, h, threshold, auto_dock, EdgeInsets::default())
}

pub fn resize_for_dock(
    work: Bounds,
    dock_edge: DockEdge,
    cur_x: f64,
    cur_y: f64,
    cur_w: f64,
    cur_h: f64,
    new_w: f64,
    new_h: f64,
) -> (i32, i32) {
    let target_x = match dock_edge {
        DockEdge::Left => work.x,
        DockEdge::Right => work.x + work.width - new_w,
        DockEdge::Top | DockEdge::None => {
            // Keep right-aligned if closer to right edge so expanding doesn't clip off-screen.
            let right_edge = cur_x + cur_w;
            let dist_right = (work.x + work.width - right_edge).abs();
            let dist_left = (cur_x - work.x).abs();
            if dist_right < dist_left {
                right_edge - new_w
            } else {
                cur_x
            }
        }
    };

    let target_y = match dock_edge {
        DockEdge::Top => work.y,
        DockEdge::Left | DockEdge::Right | DockEdge::None => {
            let bottom_edge = cur_y + cur_h;
            if cur_y + new_h > work.y + work.height {
                bottom_edge - new_h
            } else {
                cur_y
            }
        }
    };

    clamp_position(work, target_x, target_y, new_w, new_h)
}

/// Computes the physical `(x, y, height)` for a tray/status-bar popover window
/// anchored near `tray_rect` (if known) or to the platform's default tray corner.
pub fn position_popover_near_tray(
    monitor: Bounds,
    work: Bounds,
    tray_rect: Option<Bounds>,
    win_w: f64,
    preferred_h: f64,
    min_h: f64,
    scale: f64,
    prefer_bottom_fallback: bool,
) -> (i32, i32, u32) {
    let margin = (10.0 * scale).round();
    let gap = (6.0 * scale).round();

    let cap_h = (work.height * 0.88).min(work.height - gap * 2.0).max(1.0);
    let final_h = preferred_h.clamp(min_h.min(cap_h), cap_h);

    let min_x = work.x + margin;
    let max_x = (work.x + work.width - win_w - margin).max(min_x);
    let raw_x = match tray_rect {
        Some(tray) => tray.x + tray.width / 2.0 - win_w / 2.0,
        None => work.x + work.width - win_w - margin,
    };
    let x = raw_x.clamp(min_x, max_x);

    let min_y = work.y + gap;
    let max_y = (work.y + work.height - final_h - gap).max(min_y);
    let raw_y = match tray_rect {
        Some(tray) => {
            let tray_mid_y = tray.y + tray.height / 2.0;
            let mon_mid_y = monitor.y + monitor.height / 2.0;
            if tray_mid_y < mon_mid_y {
                (tray.y + tray.height).max(work.y) + gap
            } else {
                tray.y.min(work.y + work.height) - final_h - gap
            }
        }
        None => {
            if prefer_bottom_fallback {
                work.y + work.height - final_h - gap
            } else {
                work.y + gap
            }
        }
    };
    let y = raw_y.clamp(min_y, max_y);

    (
        x.round() as i32,
        y.round() as i32,
        final_h.round().max(1.0) as u32,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn clamps_across_negative_and_hidpi_monitors() {
        for scale in [1.0, 1.25, 1.5, 2.0] {
            for work in [
                Bounds {
                    x: 0.0,
                    y: 0.0,
                    width: 1920.0,
                    height: 1040.0,
                },
                Bounds {
                    x: -2560.0,
                    y: -120.0,
                    width: 2560.0,
                    height: 1400.0,
                },
            ] {
                let w = 408.0 * scale;
                let h = 88.0 * scale;
                let (dx, dy) = default_hud_position(work, scale, w, h);
                assert!(dx as f64 >= work.x);
                assert!(dy as f64 >= work.y);
                assert!(dx as f64 + w <= work.x + work.width + 1.0);
                assert!(dy as f64 + h <= work.y + work.height + 1.0);
            }
        }
    }

    #[test]
    fn snaps_to_left_right_and_top_edges() {
        let work = Bounds {
            x: 0.0,
            y: 40.0,
            width: 1920.0,
            height: 1000.0,
        };
        let (edge_l, lx, _) = detect_dock_edge(work, 12.0, 300.0, 300.0, 64.0, 14.0, true);
        assert_eq!(edge_l, DockEdge::Left);
        assert_eq!(lx, 0);

        let (edge_r, rx, _) = detect_dock_edge(work, 1610.0, 300.0, 300.0, 64.0, 14.0, true);
        assert_eq!(edge_r, DockEdge::Right);
        assert_eq!(rx, 1620);

        let (edge_t, _, ty) = detect_dock_edge(work, 700.0, 52.0, 300.0, 64.0, 14.0, true);
        assert_eq!(edge_t, DockEdge::Top);
        assert_eq!(ty, 40);

        let (edge_none, _, _) = detect_dock_edge(work, 40.0, 300.0, 300.0, 64.0, 14.0, true);
        assert_eq!(edge_none, DockEdge::None);

        let (edge_disabled, _, _) = detect_dock_edge(work, 0.0, 300.0, 300.0, 64.0, 14.0, false);
        assert_eq!(edge_disabled, DockEdge::None);
    }

    #[test]
    fn resize_keeps_right_docked_capsule_anchored_to_right_edge() {
        let work = Bounds {
            x: 0.0,
            y: 0.0,
            width: 1920.0,
            height: 1040.0,
        };
        let (x, y) = resize_for_dock(work, DockEdge::Right, 1896.0, 200.0, 24.0, 88.0, 340.0, 250.0);
        assert_eq!(x, 1920 - 340);
        assert_eq!(y, 200);
    }

    #[test]
    fn resizing_preserves_the_tray_edge_on_secondary_displays() {
        for scale in [1.0, 1.25, 2.0] {
            let work = Bounds {
                x: -1440.0 * scale,
                y: 0.0,
                width: 1440.0 * scale,
                height: 900.0 * scale,
            };
            for bottom in [false, true] {
                let tray = Bounds {
                    x: -480.0 * scale,
                    y: if bottom { work.height } else { -32.0 * scale },
                    width: 32.0 * scale,
                    height: 32.0 * scale,
                };
                let place = |height| {
                    position_popover_near_tray(
                        work,
                        work,
                        Some(tray),
                        740.0 * scale,
                        height * scale,
                        380.0 * scale,
                        scale,
                        bottom,
                    )
                };
                let (x, y, h) = place(590.0);
                let (next_x, next_y, next_h) = place(736.0);
                assert_eq!(x, next_x);
                assert!(next_h > h);
                if bottom {
                    assert!(((y + h as i32) - (next_y + next_h as i32)).abs() <= 1);
                } else {
                    assert_eq!(y, next_y);
                }
            }
        }
    }

    #[test]
    fn short_work_area_takes_priority_over_minimum_popover_height() {
        let work = Bounds {
            x: 0.0,
            y: 0.0,
            width: 1024.0,
            height: 400.0,
        };
        let (_, y, h) =
            position_popover_near_tray(work, work, None, 740.0, 752.0, 380.0, 1.0, true);
        assert_eq!(h, 352);
        assert!(y >= 6 && y + h as i32 <= 394);
    }

    #[test]
    fn popover_anchors_below_macos_retina_menu_bar() {
        let scale = 2.0;
        let monitor = Bounds {
            x: 0.0,
            y: 0.0,
            width: 3024.0,
            height: 1964.0,
        };
        let work = Bounds {
            x: 0.0,
            y: 74.0,
            width: 3024.0,
            height: 1890.0,
        };
        let win_w = 660.0 * scale;
        let pref_h = 720.0 * scale;
        let min_h = 420.0 * scale;

        // Top-right menu bar icon: clamped to right margin, placed directly below menu bar + gap.
        let tray_right = Bounds {
            x: 2820.0,
            y: 0.0,
            width: 120.0,
            height: 74.0,
        };
        let (rx, ry, rh) = position_popover_near_tray(
            monitor,
            work,
            Some(tray_right),
            win_w,
            pref_h,
            min_h,
            scale,
            false,
        );
        assert_eq!(rx, (3024.0 - win_w - 20.0) as i32);
        assert_eq!(ry, (74.0 + 12.0) as i32);
        assert_eq!(rh, pref_h as u32);

        // Top-center menu bar icon: centered under tray icon.
        let tray_mid = Bounds {
            x: 1900.0,
            y: 0.0,
            width: 100.0,
            height: 74.0,
        };
        let (mx, my, _) = position_popover_near_tray(
            monitor,
            work,
            Some(tray_mid),
            win_w,
            pref_h,
            min_h,
            scale,
            false,
        );
        assert_eq!(mx, (1950.0 - win_w / 2.0) as i32);
        assert_eq!(my, (74.0 + 12.0) as i32);
    }

    #[test]
    fn popover_anchors_above_windows_bottom_taskbar_and_clamps_small_screens() {
        for scale in [1.0, 1.25, 1.5] {
            let monitor = Bounds {
                x: 0.0,
                y: 0.0,
                width: 1920.0 * scale,
                height: 1080.0 * scale,
            };
            let work = Bounds {
                x: 0.0,
                y: 0.0,
                width: 1920.0 * scale,
                height: 1032.0 * scale,
            };
            let tray = Bounds {
                x: 1780.0 * scale,
                y: 1032.0 * scale,
                width: 32.0 * scale,
                height: 48.0 * scale,
            };
            let win_w = 660.0 * scale;
            let pref_h = 720.0 * scale;
            let min_h = 420.0 * scale;

            let (x, y, h) = position_popover_near_tray(
                monitor,
                work,
                Some(tray),
                win_w,
                pref_h,
                min_h,
                scale,
                true,
            );
            let gap = (6.0 * scale).round();
            assert!((x as f64) + win_w <= work.x + work.width);
            assert_eq!(y, (work.height - (h as f64) - gap).round() as i32);
        }

        // Negative-coordinate secondary monitor with top taskbar.
        let neg_monitor = Bounds {
            x: -2560.0,
            y: 0.0,
            width: 2560.0,
            height: 1440.0,
        };
        let neg_work = Bounds {
            x: -2560.0,
            y: 48.0,
            width: 2560.0,
            height: 1392.0,
        };
        let top_tray = Bounds {
            x: -200.0,
            y: 0.0,
            width: 32.0,
            height: 48.0,
        };
        let (nx, ny, _) = position_popover_near_tray(
            neg_monitor,
            neg_work,
            Some(top_tray),
            660.0,
            720.0,
            420.0,
            1.0,
            true,
        );
        assert!(nx >= -2550);
        assert!(nx + 660 <= -10);
        assert_eq!(ny, 54);

        // Small 1280x720 screen clamps height to 88% of work area.
        let small_mon = Bounds {
            x: 0.0,
            y: 0.0,
            width: 1280.0,
            height: 720.0,
        };
        let small_work = Bounds {
            x: 0.0,
            y: 0.0,
            width: 1280.0,
            height: 680.0,
        };
        let (_, sy, sh) = position_popover_near_tray(
            small_mon,
            small_work,
            None,
            660.0,
            720.0,
            420.0,
            1.0,
            true,
        );
        assert!(sh < 720);
        assert!(sy >= 6);
        assert!(sy + sh as i32 <= 680);

        // Fallback without tray rect: macOS top-right vs Windows bottom-right.
        let (_, mac_y, mac_h) = position_popover_near_tray(
            small_mon,
            small_work,
            None,
            660.0,
            500.0,
            420.0,
            1.0,
            false,
        );
        assert_eq!(mac_y, 6);
        assert_eq!(mac_h, 500);

        // Sleek 468px popover anchors cleanly on both macOS Retina and Windows bottom taskbar.
        let mac_mon = Bounds {
            x: 0.0,
            y: 0.0,
            width: 3024.0,
            height: 1964.0,
        };
        let mac_work = Bounds {
            x: 0.0,
            y: 74.0,
            width: 3024.0,
            height: 1890.0,
        };
        let (px468, py468, ph468) = position_popover_near_tray(
            mac_mon,
            mac_work,
            None,
            468.0 * 2.0,
            680.0 * 2.0,
            380.0 * 2.0,
            2.0,
            false,
        );
        assert_eq!(px468, (3024.0 - 468.0 * 2.0 - 20.0) as i32);
        assert_eq!(py468, 86);
        assert_eq!(ph468, 1360);

        let win_mon = Bounds {
            x: 0.0,
            y: 0.0,
            width: 1920.0,
            height: 1080.0,
        };
        let win_work = Bounds {
            x: 0.0,
            y: 0.0,
            width: 1920.0,
            height: 1032.0,
        };
        let win_tray = Bounds {
            x: 1780.0,
            y: 1032.0,
            width: 32.0,
            height: 48.0,
        };
        let (wx468, wy468, wh468) = position_popover_near_tray(
            win_mon,
            win_work,
            Some(win_tray),
            468.0,
            680.0,
            380.0,
            1.0,
            true,
        );
        assert!(wx468 + 468 <= 1910);
        assert_eq!(wy468, (1032.0 - wh468 as f64 - 6.0) as i32);
    }

    #[test]
    fn detects_dock_edge_when_constrained_by_macos_dock_insets() {
        // Retina 2x display: 3420px wide, 62pt (124px) permanent Dock on right, 36pt (72px) snap threshold.
        let work = Bounds {
            x: 0.0,
            y: 78.0,
            width: 3420.0,
            height: 2146.0,
        };
        let insets_right = EdgeInsets {
            left: 0.0,
            right: 124.0,
        };
        let capsule_w = 760.0;
        let capsule_h = 104.0;
        let dock_stop_x = 3420.0 - 124.0 - capsule_w; // Flush against Right Dock
        let (edge, sx, sy) = detect_dock_edge_with_insets(
            work,
            dock_stop_x,
            400.0,
            capsule_w,
            capsule_h,
            72.0,
            true,
            insets_right,
        );
        assert_eq!(edge, DockEdge::Right);
        assert_eq!(sx, 3420 - 760);
        assert_eq!(sy, 400);

        // Dragging further left (> 36pt away from Right Dock) must undock.
        let (undocked, _, _) = detect_dock_edge_with_insets(
            work,
            dock_stop_x - 86.0, // dist_right = 210.0 -> eff_right = 86.0 > 72.0
            400.0,
            capsule_w,
            capsule_h,
            72.0,
            true,
            insets_right,
        );
        assert_eq!(undocked, DockEdge::None);

        // Flush against Left Dock (124px inset) snaps to DockEdge::Left at work.x.
        let insets_left = EdgeInsets {
            left: 124.0,
            right: 0.0,
        };
        let (edge_l, lx, _) = detect_dock_edge_with_insets(
            work,
            124.0,
            400.0,
            capsule_w,
            capsule_h,
            72.0,
            true,
            insets_left,
        );
        assert_eq!(edge_l, DockEdge::Left);
        assert_eq!(lx, 0);

        // Top-right corner with Right Dock prefers Right when eff_right < eff_top.
        let (corner_edge, cx, _) = detect_dock_edge_with_insets(
            work,
            dock_stop_x,
            130.0, // dist_top = 52.0, eff_right = 0.0
            capsule_w,
            capsule_h,
            72.0,
            true,
            insets_right,
        );
        assert_eq!(corner_edge, DockEdge::Right);
        assert_eq!(cx, 3420 - 760);
    }

    #[test]
    fn point_in_rect_handles_inside_padding_and_outside() {
        assert!(point_in_rect(100.0, 50.0, 100.0, 40.0, 200.0, 40.0, 6.0));
        assert!(point_in_rect(94.5, 34.5, 100.0, 40.0, 200.0, 40.0, 6.0));
        assert!(!point_in_rect(93.5, 50.0, 100.0, 40.0, 200.0, 40.0, 6.0));
        assert!(!point_in_rect(150.0, 86.5, 100.0, 40.0, 200.0, 40.0, 6.0));
    }
}
