plugins { id("com.android.application") version "9.5.3" }

android {
    namespace = "io.github.profmancusoa.timeline"
    compileSdk = 36
    defaultConfig {
        applicationId = "io.github.profmancusoa.timeline"
        minSdk = 31
        targetSdk = 36
        versionCode = 16
        versionName = "1.1.5"
    }
}

dependencies { testImplementation("junit:junit:4.13.2") }
