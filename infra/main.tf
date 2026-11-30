resource "oci_identity_compartment" "selfphotos" {
  count = var.oracle_server ? 1 : 0

  compartment_id = var.oci_tenancy_ocid
  name           = "selfphotos"
  description    = "SelfPhotos (Immich). Managed by Terraform."
}

module "oci_network" {
  source = "./modules/oci-network"
  count  = var.oracle_server ? 1 : 0

  compartment_id   = oci_identity_compartment.selfphotos[0].id
  ssh_allowed_cidr = var.ssh_allowed_cidr
}

module "oci_vm" {
  source = "./modules/oci-vm"
  count  = var.oracle_server ? 1 : 0

  tenancy_ocid   = var.oci_tenancy_ocid
  compartment_id = oci_identity_compartment.selfphotos[0].id
  subnet_id      = module.oci_network[0].subnet_id
  ssh_public_key = file(pathexpand(var.ssh_public_key_path))
}

module "oci_budget" {
  source = "./modules/oci-budget"
  count  = var.oracle_server ? 1 : 0

  tenancy_ocid = var.oci_tenancy_ocid
  amount       = var.budget_amount
  alert_email  = var.budget_alert_email
}

module "backup" {
  source = "./modules/aws-backup"
  count  = var.aws_backup ? 1 : 0

  bucket_name = var.backup_bucket_name
}

module "dns" {
  source = "./modules/cloudflare-dns"
  count  = var.cloudflare_dns ? 1 : 0

  zone_name  = var.domain
  subdomains = var.subdomains
  ipv4       = var.oracle_server ? one(module.oci_vm[*].public_ip) : var.server_ipv4
}
