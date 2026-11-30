provider "oci" {
  region              = var.oci_region
  config_file_profile = var.oci_config_profile
}

provider "aws" {
  region  = var.aws_region
  profile = var.aws_backup && var.aws_profile != "" ? var.aws_profile : null

  access_key                  = var.aws_backup ? null : "unused"
  secret_key                  = var.aws_backup ? null : "unused"
  skip_credentials_validation = var.aws_backup ? null : true
  skip_requesting_account_id  = var.aws_backup ? null : true
  skip_metadata_api_check     = var.aws_backup ? null : true

  default_tags {
    tags = {
      project    = "selfphotos"
      managed-by = "terraform"
    }
  }
}

provider "cloudflare" {}
