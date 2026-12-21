{ config, lib, pkgs, ... }:
let cfg = config.services.alanix-sports;
in {
  options.services.alanix-sports = {
    enable = lib.mkEnableOption "Alanix Sports";
    package = lib.mkOption {
      type = lib.types.package;
      description = "Alanix Sports application package";
      default = pkgs.callPackage ./package.nix {};
    };
    host = lib.mkOption { type = lib.types.str; default = "127.0.0.1"; };
    port = lib.mkOption { type = lib.types.port; default = 8585; };
    openFirewall = lib.mkEnableOption "opening the Alanix Sports port";
  };
  config = lib.mkIf cfg.enable {
    networking.firewall.allowedTCPPorts = lib.optional cfg.openFirewall cfg.port;
    systemd.services.alanix-sports = {
      description = "Alanix Sports";
      wantedBy = [ "multi-user.target" ];
      after = [ "network-online.target" ];
      wants = [ "network-online.target" ];
      serviceConfig = {
        ExecStart = "${cfg.package}/bin/alanix-sports --host ${lib.escapeShellArg cfg.host} --port ${toString cfg.port}";
        DynamicUser = true;
        Restart = "on-failure";
        RestartSec = 5;
        NoNewPrivileges = true;
        ProtectSystem = "strict";
        ProtectHome = true;
        PrivateTmp = true;
        PrivateDevices = true;
        ProtectKernelTunables = true;
        ProtectKernelModules = true;
        ProtectControlGroups = true;
        RestrictAddressFamilies = [ "AF_UNIX" "AF_INET" "AF_INET6" ];
        CapabilityBoundingSet = "";
      };
    };
  };
}
