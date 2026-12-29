"""BoxStick: RadioMaster radios as joysticks for the machines in Dirt Town. Made by TREISPE."""
import sys

if __name__ == "__main__":
    try:
        from boxer.app import main
    except ImportError as ex:
        print("Something is missing: %s\nRun setup.bat first." % ex)
        input("Press Enter to close")
        sys.exit(1)
    sys.exit(main())
