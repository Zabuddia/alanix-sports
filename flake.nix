{
  description = "Alanix Sports, a private self-hosted sports frontend";
  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-26.11";
  outputs = { self, nixpkgs }:
    let
      each = nixpkgs.lib.genAttrs [ "x86_64-linux" "aarch64-linux" ];
    in {
      packages = each (system: { default = nixpkgs.legacyPackages.${system}.callPackage ./package.nix {}; });
      apps = each (system: { default = { type = "app"; program = "${self.packages.${system}.default}/bin/alanix-sports"; }; });
      devShells = each (system: let pkgs = nixpkgs.legacyPackages.${system}; in {
        default = pkgs.mkShell { packages = [ (pkgs.python3.withPackages (p: [ p.fastapi p.uvicorn p.httpx p.pytest ])) ]; };
      });
      checks = each (system: { package = self.packages.${system}.default; });
      nixosModules.default = import ./module.nix;
    };
}
